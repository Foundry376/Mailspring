import React from 'react';
import { localized } from 'mailspring-exports';

import { keyAndModifiersForEvent } from './mousetrap-keybinding-helpers';
import { keystrokeFromKey } from './user-keymap';
import { renderKeystrokes } from './keystrokes';

// Mousetrap waits this long for the next key of a sequence (_resetSequenceTimer in mousetrap.js),
// so a plain key recorded alone is the same key the keymap will later wait for.
const SEQUENCE_TIMEOUT_MS = 1000;

const MODIFIER_KEYS = ['mod', 'meta', 'command', 'ctrl', 'alt', 'shift'];

interface ShortcutRecorderProps {
  placeholder: string;
  /**
   * Called with the keys pressed so far, and the modifiers held for the next key, whenever either
   * changes. The recorder listens until it's removed.
   */
  onChange?: (binding: string, heldModifiers: string[]) => void;
  /** Called once with the shortcut pressed, when `onChange` isn't given. */
  onRecord?: (binding: string) => void;
  /** `refocus` is false when focus has already moved elsewhere. */
  onCancel: (options: { refocus: boolean }) => void;
}

interface ShortcutRecorderState {
  keystrokes: string[];
  /** Modifiers held down before a key comes with them, as the event names them. */
  heldModifiers: string[];
}

/**
 * Takes focus and records the shortcut pressed. Every keymap is suspended while it is
 * mounted, so the keys reach nothing but the recorder.
 */
export class ShortcutRecorder extends React.Component<
  ShortcutRecorderProps,
  ShortcutRecorderState
> {
  _ref = React.createRef<HTMLSpanElement>();
  _sequenceTimer: NodeJS.Timeout = null;

  state = { keystrokes: [], heldModifiers: [] };

  componentDidMount() {
    AppEnv.keymaps.suspendAllKeymaps();
    this._ref.current.focus();
  }

  componentWillUnmount() {
    clearTimeout(this._sequenceTimer);
    AppEnv.keymaps.resumeAllKeymaps();
  }

  _onBlur = () => {
    this.props.onCancel({ refocus: false });
  };

  _onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();

    const [eventKey, eventMods] = keyAndModifiersForEvent(event);
    if (!eventKey) {
      return;
    }
    if (MODIFIER_KEYS.includes(eventKey)) {
      this._holdModifiers(eventMods);
      return;
    }
    if (eventKey === 'esc') {
      this.props.onCancel({ refocus: true });
      return;
    }

    const keystrokes = [
      ...this.state.keystrokes,
      keystrokeFromKey(eventKey, eventMods, process.platform),
    ];
    const binding = keystrokes.join(' ');
    this.setState({ keystrokes, heldModifiers: [] }, () => {
      if (this.props.onChange) {
        this.props.onChange(binding, []);
      } else if (eventMods.length > 0 || keystrokes.length >= 2) {
        this.props.onRecord(binding);
      } else {
        this._sequenceTimer = setTimeout(() => this.props.onRecord(binding), SEQUENCE_TIMEOUT_MS);
      }
    });
  };

  _onKeyUp = (event: React.KeyboardEvent<HTMLElement>) => {
    const [eventKey, eventMods] = keyAndModifiersForEvent(event);
    if (MODIFIER_KEYS.includes(eventKey)) {
      this._holdModifiers(eventMods);
    }
  };

  _holdModifiers(heldModifiers: string[]) {
    this.setState({ heldModifiers }, () => {
      this.props.onChange?.(this.state.keystrokes.join(' '), heldModifiers);
    });
  }

  render() {
    const { keystrokes, heldModifiers } = this.state;
    const held = heldModifiers.join('+');
    const shown = (held ? [...keystrokes, held] : keystrokes).join(' ');
    return (
      <span
        className={shown ? 'shortcut-recorder has-keys' : 'shortcut-recorder'}
        ref={this._ref}
        tabIndex={-1}
        onKeyDown={this._onKeyDown}
        onKeyUp={this._onKeyUp}
        onBlur={this._onBlur}
      >
        {shown ? (
          <>
            {renderKeystrokes(shown, 0)}
            <span>{held ? '…' : `${localized('then')} …`}</span>
          </>
        ) : (
          this.props.placeholder
        )}
      </span>
    );
  }
}
