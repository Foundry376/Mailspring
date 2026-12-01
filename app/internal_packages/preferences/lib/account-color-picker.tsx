import classnames from 'classnames';
import React from 'react';
import { localized } from 'mailspring-exports';

const BLUE = '#419bf9';

// As vivid as the blue where they can be, without turning neon, and easy to tell apart.
const PRESETS = [
  { color: '#dc3e42', name: localized('Red') },
  { color: '#fa8226', name: localized('Orange') },
  { color: '#f7c82d', name: localized('Yellow') },
  { color: '#2fbd4a', name: localized('Green') },
  { color: '#20a09c', name: localized('Teal') },
  { color: BLUE, name: localized('Blue') },
  { color: '#7f4fd4', name: localized('Purple') },
  { color: '#f361af', name: localized('Pink') },
  { color: '#9c5912', name: localized('Brown') },
];

interface AccountColorPickerProps {
  /** Empty for no color. */
  color: string;
  onSave: (color: string) => void;
}

interface AccountColorPickerState {
  /** The custom color being picked, which changes as the pointer moves; null when not picking. */
  picked: string | null;
}

export class AccountColorPicker extends React.Component<
  AccountColorPickerProps,
  AccountColorPickerState
> {
  static displayName = 'AccountColorPicker';

  state: AccountColorPickerState = { picked: null };

  componentWillUnmount() {
    this._savePicked();
  }

  _savePicked() {
    if (this.state.picked !== null) {
      this.props.onSave(this.state.picked);
    }
  }

  _onSelect = (color: string) => {
    this.setState({ picked: null });
    this.props.onSave(color);
  };

  _onPickerBlur = () => {
    this._savePicked();
    this.setState({ picked: null });
  };

  _renderOption(color: string, name: string) {
    return (
      <input
        key={color}
        type="radio"
        name="account-color"
        className={classnames({ 'no-color': !color })}
        style={color ? { backgroundColor: color } : undefined}
        title={name}
        aria-label={name}
        checked={color === (this.state.picked ?? this.props.color)}
        onChange={() => this._onSelect(color)}
      />
    );
  }

  render() {
    const color = this.state.picked ?? this.props.color;
    const isCustom = !!color && !PRESETS.some((preset) => preset.color === color);

    return (
      <div
        className="account-color-picker"
        role="radiogroup"
        aria-label={localized('Account Color')}
      >
        {this._renderOption('', localized('None'))}
        {PRESETS.map((preset) => this._renderOption(preset.color, preset.name))}
        <input
          type="color"
          className={classnames({ chosen: isCustom })}
          title={localized('Custom')}
          aria-label={localized('Custom')}
          // Picking the color it already shows does nothing, and it shows black if left empty.
          value={color || BLUE}
          onChange={(e) => this.setState({ picked: e.target.value })}
          onBlur={this._onPickerBlur}
        />
      </div>
    );
  }
}
