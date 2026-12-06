import classnames from 'classnames';
import React from 'react';
import { localized } from 'mailspring-exports';

const BLUE = '#419bf9';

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

let pickerCount = 0;

// A color input only shows `#rrggbb`, and a signature's Theme Color was once typed text, so it
// can be a name like "purple" or a short hex.
const asHex = (color: string) => {
  const context = document.createElement('canvas').getContext('2d');
  context.fillStyle = color;
  return context.fillStyle as string;
};

interface ColorPickerProps {
  /** Names the set of choices for screen readers. */
  label: string;
  color: string;
  onSave: (color: string) => void;
  /** Off leaves only None and the system's picker. */
  presets?: boolean;
}

interface ColorPickerState {
  picked: string | null;
}

/** None, the preset colors, and any other color from the system's picker. */
export class ColorPicker extends React.Component<ColorPickerProps, ColorPickerState> {
  static displayName = 'ColorPicker';

  static defaultProps = { presets: true };

  state: ColorPickerState = { picked: null };

  // Each picker's choices are their own radio group.
  _name = `color-picker-${++pickerCount}`;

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
        name={this._name}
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
    const { presets } = this.props;
    const color = this.state.picked ?? this.props.color;
    const isCustom = !!color && !(presets && PRESETS.some((preset) => preset.color === color));

    return (
      <div className="settings-color-picker" role="radiogroup" aria-label={this.props.label}>
        {this._renderOption('', localized('None'))}
        {presets && PRESETS.map((preset) => this._renderOption(preset.color, preset.name))}
        <input
          type="color"
          className={classnames({ chosen: isCustom })}
          title={localized('Custom')}
          aria-label={localized('Custom')}
          // Picking the color it already shows does nothing, so choosing a custom color saves the
          // one it starts on at once. It shows black if left empty.
          value={color ? asHex(color) : BLUE}
          onClick={() => !color && this._onSelect(BLUE)}
          onChange={(e) => this.setState({ picked: e.target.value })}
          onBlur={this._onPickerBlur}
        />
      </div>
    );
  }
}
