import React from 'react';
import { Actions, ISignature, localized, localizedReactFragment } from 'mailspring-exports';
import {
  SettingsAddRow,
  SettingsCallout,
  SettingsGroup,
  SettingsRemoveButton,
  SettingsRow,
} from 'mailspring-component-kit';

export interface AvailableAddress {
  email: string;
  /** The signature the address starts new messages with now, if any. */
  usedBy: ISignature | null;
}

interface SignatureAddressesProps {
  /** Addresses whose new messages start with this signature. */
  addresses: string[];
  available: AvailableAddress[];
  onAdd: (email: string) => void;
}

interface SignatureAddressesState {
  /** An address another signature uses, waiting to be moved to this one. */
  asking: AvailableAddress | null;
}

/** The addresses that use a signature, chosen here or on their account pages. */
export class SignatureAddresses extends React.Component<
  SignatureAddressesProps,
  SignatureAddressesState
> {
  state: SignatureAddressesState = { asking: null };

  _useInstead = React.createRef<HTMLButtonElement>();

  componentDidUpdate(prevProps, prevState: SignatureAddressesState) {
    if (this.state.asking && this.state.asking !== prevState.asking) {
      this._useInstead.current?.focus();
    }
  }

  _onPick = (address: AvailableAddress) => {
    if (address.usedBy) {
      this.setState({ asking: address });
    } else {
      this.setState({ asking: null });
      this.props.onAdd(address.email);
    }
  };

  _onShowMenu = () => {
    const { asking } = this.state;
    const choices = this.props.available.filter((a) => a.email !== asking?.email);
    require('@electron/remote')
      .Menu.buildFromTemplate(
        choices.map((address) => ({ label: address.email, click: () => this._onPick(address) }))
      )
      .popup({});
  };

  _onUseInstead = () => {
    this.props.onAdd(this.state.asking.email);
    this.setState({ asking: null });
  };

  _onCancel = () => {
    this.setState({ asking: null });
  };

  _renderAsking({ email, usedBy }: AvailableAddress) {
    return (
      <SettingsRow
        label={
          <span className="signature-address-asking">
            <span>{email}</span>
            <SettingsCallout
              className="signature-callout"
              message={localizedReactFragment(
                '%@ already uses %@. Use this signature instead?',
                <b key="email">{email}</b>,
                <b key="signature">{usedBy.title}</b>
              )}
              confirmLabel={localized('Use Instead')}
              confirmRef={this._useInstead}
              onConfirm={this._onUseInstead}
              onCancel={this._onCancel}
            />
          </span>
        }
      >
        <SettingsRemoveButton label={localized('Remove %@', email)} onClick={this._onCancel} />
      </SettingsRow>
    );
  }

  render() {
    const { addresses, available } = this.props;
    const { asking } = this.state;
    const canAdd = available.some((a) => a.email !== asking?.email);

    return (
      <SettingsGroup
        heading={localized('Default For')}
        description={localized('New messages from these addresses start with this signature.')}
      >
        {addresses.map((email) => (
          <SettingsRow key={email} label={email}>
            <SettingsRemoveButton
              label={localized('Remove %@', email)}
              onClick={() => Actions.setDefaultSignature(email, null)}
            />
          </SettingsRow>
        ))}
        {asking && this._renderAsking(asking)}
        {canAdd && <SettingsAddRow label={localized('Add Address')} onClick={this._onShowMenu} />}
      </SettingsGroup>
    );
  }
}
