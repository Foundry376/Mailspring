import { AccountStore } from 'mailspring-exports';
import React from 'react';

class AccountColorBar extends React.Component<{ accountId?: string }, { color: string | null }> {
  static displayName = 'AccountColorBar';

  /**
   * Once any account has a colour, items of colourless accounts (and of no account) get a
   * transparent bar, so their text lines up with the coloured ones.
   */
  static colorFor(accountId?: string): string | null {
    const account = accountId ? AccountStore.accountForId(accountId) : null;
    if (account && account.color) return account.color;
    return AccountStore.accounts().some((a) => a.color) ? 'transparent' : null;
  }

  unsubscribe?: () => void;

  constructor(props) {
    super(props);
    this.state = { color: AccountColorBar.colorFor(props.accountId) };
  }

  componentDidMount() {
    this.unsubscribe = AccountStore.listen(() => {
      const nextColor = AccountColorBar.colorFor(this.props.accountId);
      if (this.state.color !== nextColor) this.setState({ color: nextColor });
    });
  }

  componentDidUpdate(prevProps: { accountId?: string }) {
    if (prevProps.accountId !== this.props.accountId) {
      this.setState({ color: AccountColorBar.colorFor(this.props.accountId) });
    }
  }

  componentWillUnmount() {
    this.unsubscribe && this.unsubscribe();
  }

  render() {
    return this.state.color ? (
      <div className="account-color-bar" style={{ backgroundColor: this.state.color }} />
    ) : null;
  }
}

export default AccountColorBar;
