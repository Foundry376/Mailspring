import React from 'react';

/* Public: A small React component which renders as a horizontal on/off switch.
   Provide it with `onChange` and `checked` props just like a checkbox:

  ```
  <Switch onChange={this._onToggleChecked} checked={this.state.form.isChecked} />
  ```
*/
type SwitchProps = {
  checked?: boolean;
  onChange: (...args: any[]) => any;
  className?: string;
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
};

const Switch: React.SFC<SwitchProps> = (props) => {
  let classnames = `${props.className || ''} slide-switch`;
  if (props.checked) {
    classnames += ' active';
  }
  if (props.disabled) {
    classnames += ' disabled';
  }

  return (
    <div
      className={classnames}
      role="switch"
      aria-checked={props.checked}
      aria-disabled={props.disabled}
      tabIndex={props.disabled ? -1 : 0}
      aria-label={props.label}
      aria-labelledby={props.labelledBy}
      onClick={props.disabled ? undefined : props.onChange}
      onKeyDown={(e) => {
        if (props.disabled) return;
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          props.onChange(e);
        }
      }}
    >
      <div className="handle" />
    </div>
  );
};

export default Switch;
