import React from 'react';
import { localized, localizedReactFragment, getCurrentLocale } from 'mailspring-exports';

import { keyAndModifiersForEvent } from './mousetrap-keybinding-helpers';
import { keystrokeFromKey } from './user-keymap';
import { formatKeystrokes, renderKeystrokes } from './keystrokes';

const MODIFIER_KEYS = ['mod', 'meta', 'command', 'ctrl', 'alt', 'shift'];

// A press in the callout keeps focus in the recorder, whose blur would cancel before the click.
const keepFocus = (event: React.MouseEvent) => event.preventDefault();

interface ShortcutRecorderProps {
  placeholder: string;
  /** Text before the keys once some are pressed, such as "Shortcuts with". */
  keysLabel?: string;
  /**
   * Called with the keys pressed so far, and the modifiers held for the next key, whenever either
   * changes. The recorder listens until it's removed.
   */
  onChange?: (binding: string, heldModifiers: string[]) => void;
  /** Called with modifiers pressed and let go on their own, before any key. */
  onTapModifiers?: (modifiers: string[]) => void;
  /** Called with the shortcut pressed once it's saved, with Enter or Save, when `onChange` isn't given. */
  onRecord?: (binding: string) => void;
  /** The command the shortcut is for, named when asking to take a key from another command. */
  commandLabel?: string;
  /** The names of the other commands that run on `binding`, which saving it takes it from. */
  takenBy?: (binding: string) => string[];
  /**
   * Whether a command, this one included, already runs on `binding`, so it can't start a longer
   * shortcut: Mousetrap would only ever wait for the next key.
   */
  isBound?: (binding: string) => boolean;
  /**
   * Whether `binding` starts a longer shortcut, so it isn't saved on its own: Mousetrap would
   * wait for the next key and never run it.
   */
  startsLongerShortcut?: (binding: string) => boolean;
  /** Whether `binding` is a single-key shortcut while those are turned off, so it won't run. */
  isOff?: (binding: string) => boolean;
  /** Turns single-key shortcuts back on, from the note that a key won't run. */
  onAllowSingleKeys?: () => void;
  /** `refocus` is false when focus has already moved elsewhere. */
  onCancel: (options: { refocus: boolean }) => void;
}

interface ShortcutRecorderState {
  keystrokes: string[];
  /** Modifiers held down before a key comes with them, as the event names them. */
  heldModifiers: string[];
  /** Whether the shortcut can't take another key, so the next one starts a new shortcut. */
  finished: boolean;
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
  /** The most modifiers held at once since they went down, until a key comes with them. */
  _tappedModifiers: string[] = [];

  state = { keystrokes: [], heldModifiers: [], finished: false };

  componentDidMount() {
    AppEnv.keymaps.suspendAllKeymaps();
    this._ref.current.focus();
  }

  componentWillUnmount() {
    AppEnv.keymaps.resumeAllKeymaps();
  }

  _onBlur = () => {
    this.props.onCancel({ refocus: false });
  };

  _onCancel = () => {
    this.props.onCancel({ refocus: true });
  };

  _onSave = () => {
    this.props.onRecord(this.state.keystrokes.join(' '));
  };

  _onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();

    const [eventKey, eventMods] = keyAndModifiersForEvent(event);
    if (!eventKey) {
      return;
    }
    if (MODIFIER_KEYS.includes(eventKey)) {
      if (eventMods.length > this._tappedModifiers.length) {
        this._tappedModifiers = eventMods;
      }
      this._holdModifiers(eventMods);
      return;
    }
    this._tappedModifiers = [];
    if (eventKey === 'esc') {
      this._onCancel();
      return;
    }

    const keystroke = keystrokeFromKey(eventKey, eventMods, process.platform);
    if (this.props.onChange) {
      const keystrokes = [...this.state.keystrokes, keystroke];
      this.setState({ keystrokes, heldModifiers: [] }, () => {
        this.props.onChange(keystrokes.join(' '), []);
      });
      return;
    }
    if (eventKey === 'enter' && eventMods.length === 0 && this.state.keystrokes.length > 0) {
      if (!this._needsSecondKey()) {
        this._onSave();
      }
      return;
    }
    // A key with a modifier, a second key, Enter as the first key, or keys a command runs end a
    // shortcut.
    const keystrokes = this.state.finished ? [keystroke] : [...this.state.keystrokes, keystroke];
    const finished =
      eventMods.length > 0 ||
      keystrokes.length >= 2 ||
      eventKey === 'enter' ||
      !!this.props.isBound?.(keystrokes.join(' '));
    this.setState({ keystrokes, heldModifiers: [], finished });
  };

  _onKeyUp = (event: React.KeyboardEvent<HTMLElement>) => {
    const [eventKey, eventMods] = keyAndModifiersForEvent(event);
    if (!MODIFIER_KEYS.includes(eventKey)) {
      return;
    }
    const tapped = this._tappedModifiers;
    if (eventMods.length === 0) {
      this._tappedModifiers = [];
      if (tapped.length > 0 && this.state.keystrokes.length === 0 && this.props.onTapModifiers) {
        this.props.onTapModifiers(tapped);
        return;
      }
    }
    this._holdModifiers(eventMods);
  };

  _holdModifiers(heldModifiers: string[]) {
    this.setState({ heldModifiers }, () => {
      this.props.onChange?.(this.state.keystrokes.join(' '), heldModifiers);
    });
  }

  _needsSecondKey() {
    const { keystrokes, finished } = this.state;
    return (
      !finished &&
      keystrokes.length > 0 &&
      !!this.props.startsLongerShortcut?.(keystrokes.join(' '))
    );
  }

  _takenBy(keystrokes: string[]) {
    return keystrokes.length && this.props.takenBy ? this.props.takenBy(keystrokes.join(' ')) : [];
  }

  _renderTakenCallout(keystrokes: string[], taken: string[]) {
    const names = new Intl.ListFormat(getCurrentLocale(), { type: 'conjunction' })
      .formatToParts(taken)
      .map((part, idx) => (part.type === 'element' ? <b key={idx}>{part.value}</b> : part.value));
    return (
      <span className="settings-callout shortcut-recorder-callout stacked" onMouseDown={keepFocus}>
        <span>
          {localizedReactFragment(
            '%@ already runs %@. Use it for %@ instead?',
            renderKeystrokes(keystrokes.join(' '), 0),
            <React.Fragment key="taken">{names}</React.Fragment>,
            <b key="command">{this.props.commandLabel}</b>
          )}
        </span>
        <span className="settings-callout-actions">
          <button className="btn btn-small" onClick={this._onCancel}>
            {localized('Cancel')}
            <kbd>{formatKeystrokes('esc')}</kbd>
          </button>
          <button className="btn btn-small" onClick={this._onSave}>
            {localized('Use Instead')}
            <kbd>{formatKeystrokes('enter')}</kbd>
          </button>
        </span>
      </span>
    );
  }

  _renderCallout() {
    const { keystrokes, finished } = this.state;
    const binding = keystrokes.join(' ');
    let hint = null;
    let note = null;
    if (keystrokes.length === 1 && keystrokes[0] === 'enter') {
      hint = localized('Press Enter again to save it');
    } else if (this._needsSecondKey()) {
      hint = localizedReactFragment(
        '%@ starts other shortcuts, so press a second key',
        renderKeystrokes(keystrokes[0], 0)
      );
    } else if (keystrokes.length > 0 && this.props.isOff?.(binding)) {
      note = localizedReactFragment(
        "Single-key shortcuts are off, so %@ won't run until you %@.",
        renderKeystrokes(binding, 0),
        <a key="allow" onClick={this.props.onAllowSingleKeys}>
          {localized('turn them on')}
        </a>
      );
    } else if (keystrokes.length === 1 && !finished) {
      hint = localizedReactFragment(
        'Press a second key, or save %@ on its own',
        renderKeystrokes(keystrokes[0], 0)
      );
    }
    return (
      <span
        className={`settings-callout shortcut-recorder-callout${hint || note ? ' stacked' : ''}`}
        onMouseDown={keepFocus}
      >
        {hint && <span className="shortcut-recorder-hint">{hint}</span>}
        {note && <span>{note}</span>}
        <span className="settings-callout-actions">
          <button className="btn btn-small" onClick={this._onCancel}>
            {localized('Cancel')}
            <kbd>{formatKeystrokes('esc')}</kbd>
          </button>
          <button
            className="btn btn-small"
            disabled={keystrokes.length === 0 || this._needsSecondKey()}
            onClick={this._onSave}
          >
            {localized('Save')}
            <kbd>{formatKeystrokes('enter')}</kbd>
          </button>
        </span>
      </span>
    );
  }

  render() {
    const { keystrokes, heldModifiers, finished } = this.state;
    const held = heldModifiers.join('+');
    // Modifiers held after a finished shortcut start the next one, so they show on their own.
    const kept = held && finished ? [] : keystrokes;
    const shown = (held ? [...kept, held] : kept).join(' ');
    const taken = this._takenBy(kept);
    // The callout is about what Enter or Save would save, even while held modifiers start over.
    const savedTaken = this._takenBy(keystrokes);
    const recorder = (
      <span
        className={['shortcut-recorder', shown && 'has-keys', taken.length > 0 && 'taken']
          .filter(Boolean)
          .join(' ')}
        ref={this._ref}
        tabIndex={-1}
        onKeyDown={this._onKeyDown}
        onKeyUp={this._onKeyUp}
        onBlur={this._onBlur}
      >
        {shown ? (
          <>
            {this.props.keysLabel && (
              <span className="shortcut-recorder-label">{this.props.keysLabel}</span>
            )}
            {renderKeystrokes(shown, 0)}
            {held ? <span>…</span> : !finished && <span>{localized('then')} …</span>}
          </>
        ) : (
          this.props.placeholder
        )}
      </span>
    );
    if (this.props.onChange) {
      return recorder;
    }
    return (
      <>
        {recorder}
        {savedTaken.length > 0
          ? this._renderTakenCallout(keystrokes, savedTaken)
          : this._renderCallout()}
      </>
    );
  }
}
