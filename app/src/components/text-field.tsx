import classnames from 'classnames';
import React from 'react';

/**
 * Moves focus to the field's nearest parent that takes it, such as the event panel or
 * Preferences, whose handlers then get the next key, or leaves it on the page.
 */
export function leaveField(field: HTMLElement) {
  const parent = field.parentElement.closest<HTMLElement>('[tabindex]');
  if (parent) parent.focus();
  else field.blur();
}

interface TextFieldProps {
  value: string;
  placeholder: string;
  /** May return the text to show, if it isn't saved as typed. */
  onSave: (value: string) => string | void;
  className?: string;
  'aria-label'?: string;
  /** A textarea that grows with its text, where Enter starts a new line. */
  multiline?: boolean;
  /** Shown instead of the field until it is clicked, e.g. notes with their links live. */
  display?: React.ReactNode;
  /** Saves text still being edited when the field is removed, which doesn't blur it. */
  saveOnUnmount?: boolean;
  /** Called once the field loses focus, after any save, e.g. to stop showing it. */
  onBlur?: () => void;
}

interface TextFieldState {
  /** What the field holds while focused; null when not editing. */
  draft: string | null;
  /** What to show until `value` changes: the text just saved, or what `onSave` returned. */
  saved: string | null;
}

/**
 * Text saved when the field loses focus, or on Enter in a single line. Esc puts back the saved
 * value without saving.
 */
export class TextField extends React.Component<TextFieldProps, TextFieldState> {
  static displayName = 'TextField';

  state: TextFieldState = { draft: null, saved: null };

  _field = React.createRef<HTMLInputElement & HTMLTextAreaElement>();
  _reverting = false;

  componentDidUpdate(prevProps: TextFieldProps, prevState: TextFieldState) {
    if (prevProps.value !== this.props.value && this.state.saved !== null) {
      this.setState({ saved: null });
    }
    if (this.props.multiline) this._fitHeight();
    if (prevState.draft === null && this.state.draft !== null) this._field.current?.focus();
  }

  componentWillUnmount() {
    if (this.props.saveOnUnmount && this._hasUnsavedDraft()) {
      this.props.onSave(this.state.draft);
    }
  }

  focus() {
    this._startEditing();
  }

  _shown() {
    return this.state.draft ?? this.state.saved ?? this.props.value;
  }

  _startEditing = () => {
    if (this.state.draft === null) {
      this.setState({ draft: this._shown() });
    }
  };

  // A link in the display opens the link rather than the field.
  _onDisplayClick = (e: React.MouseEvent) => {
    if (!(e.target as HTMLElement).closest('a')) this._startEditing();
  };

  _fitHeight() {
    const el = this._field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }

  _onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      this._revert();
    } else if (e.key === 'Enter' && !this.props.multiline) {
      this._field.current?.blur();
    }
  };

  _revert() {
    this._reverting = true;
    leaveField(this._field.current);
    this._reverting = false;
  }

  _onBlur = () => {
    const { draft } = this.state;
    if (this._reverting || !this._hasUnsavedDraft()) {
      this.setState({ draft: null });
    } else {
      this.setState({ draft: null, saved: draft });
      const saved = this.props.onSave(draft);
      if (typeof saved === 'string') this.setState({ saved });
    }
    this.props.onBlur?.();
  };

  _hasUnsavedDraft() {
    const { draft } = this.state;
    return draft !== null && draft !== this._savedOrValue();
  }

  _savedOrValue() {
    return this.state.saved ?? this.props.value;
  }

  render() {
    const { placeholder, multiline, display, className } = this.props;
    const { draft } = this.state;
    if (display && draft === null && this._shown()) {
      return (
        <div className={className} onClick={this._onDisplayClick}>
          {display}
        </div>
      );
    }
    const Field = multiline ? 'textarea' : 'input';
    return (
      <Field
        ref={this._field}
        className={classnames('text-field', className)}
        aria-label={this.props['aria-label']}
        value={this._shown()}
        placeholder={placeholder}
        rows={multiline ? 1 : undefined}
        onFocus={this._startEditing}
        onChange={(e) => this.setState({ draft: e.target.value })}
        onKeyDown={this._onKeyDown}
        onBlur={this._onBlur}
      />
    );
  }
}
