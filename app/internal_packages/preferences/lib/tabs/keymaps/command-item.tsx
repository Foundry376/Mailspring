import React from 'react';
import { localized } from 'mailspring-exports';

import {
  updateUserKeymap,
  withoutBinding,
  pressedKeys,
  commandsOnKey,
  keymapWithBinding,
} from './user-keymap';
import { renderKeystrokes } from './keystrokes';
import { commandLabels } from './displayed-keybindings';
import { startsLongerShortcut } from './shortcut-search';
import { ShortcutRecorder } from './shortcut-recorder';

interface CommandKeybindingProps {
  /** Every listed command's keys, this one's included. */
  listedBindings: { [command: string]: string[] };
  label: string;
  command: string;
  /** Whether the user keymap sets this command's keys, so it can be reset to the template's. */
  customized: boolean;
  /** The keys the user added to this command, beyond its default keys. */
  added: string[];
  /** For each of this command's keys that another command also runs on, those commands' names. */
  conflicts: { [binding: string]: string[] };
  /** Whether keys without Ctrl, Alt or Cmd are turned off, so this row shows them as off. */
  singleKeysOff: boolean;
}
interface CommandKeybindingState {
  recording: boolean;
}

export default class CommandKeybinding extends React.Component<
  CommandKeybindingProps,
  CommandKeybindingState
> {
  _addButtonRef = React.createRef<HTMLButtonElement>();

  constructor(props) {
    super(props);
    this.state = { recording: false };
  }

  _onStartRecording = () => {
    this.setState({ recording: true });
  };

  // Focus goes back to the + button: left on the body, the next key would reach the mail list.
  _stopRecording = ({ refocus }: { refocus: boolean }) => {
    this.setState({ recording: false }, () => {
      if (refocus) {
        this._addButtonRef.current.focus();
      }
    });
  };

  /** Writes this command's keys to the user keymap, or removes its entry when given null. */
  _saveBindings(bindings: string[] | null) {
    updateUserKeymap((keymap) => {
      if (bindings) {
        keymap[this.props.command] = bindings;
      } else {
        delete keymap[this.props.command];
      }
      return keymap;
    });
  }

  _isBound = (binding: string) =>
    commandsOnKey(this.props.listedBindings, binding, process.platform).length > 0;

  _takenBy = (binding: string) =>
    commandsOnKey(this.props.listedBindings, binding, process.platform)
      .filter((other) => other !== this.props.command)
      .map((other) => commandLabels[other]);

  _startsLongerShortcut = (binding: string) =>
    startsLongerShortcut(this.props.listedBindings, binding, process.platform);

  _onRecord = (binding: string) => {
    const { listedBindings, command } = this.props;
    updateUserKeymap((keymap) =>
      keymapWithBinding(keymap, listedBindings, command, binding, process.platform)
    );
    this._stopRecording({ refocus: true });
  };

  _isOff = (binding: string) =>
    this.props.singleKeysOff && AppEnv.keymaps.isCharacterKeyShortcut(binding);

  // Ends the recording without saving: only Enter or Save saves.
  _onAllowSingleKeys = () => {
    AppEnv.config.set('core.keymapSingleKeys', true);
    this._stopRecording({ refocus: true });
  };

  _onRemove = (binding: string) => {
    const { listedBindings, command } = this.props;
    this._saveBindings(withoutBinding(listedBindings[command], binding, process.platform));
  };

  _onReset = () => {
    this._saveBindings(null);
  };

  render() {
    const { recording } = this.state;
    const { listedBindings, command, customized, added, conflicts } = this.props;
    const bindings = listedBindings[command];

    // Templates may list mod+a and ctrl+a for one command; they are the same key
    // on Windows and Linux, so dedupe by what the user would actually press.
    const byKey = new Map(bindings.map((b) => [pressedKeys(b, process.platform), b]));
    const value = [...byKey.values()].map((binding, idx) => (
      <React.Fragment key={binding}>
        {idx > 0 && <span className="or">{localized('or')}</span>}
        <span
          className={[
            'shortcut-chip',
            conflicts[binding] ? 'conflict' : added.includes(binding) && 'added',
            this._isOff(binding) && 'off',
          ]
            .filter(Boolean)
            .join(' ')}
          title={
            this._isOff(binding)
              ? localized('Off: single-key shortcuts are turned off')
              : conflicts[binding]
                ? localized('Also runs %@', conflicts[binding].join(', '))
                : undefined
          }
        >
          {renderKeystrokes(binding, idx)}
          <button
            className="remove-shortcut"
            title={localized('Remove')}
            onClick={() => this._onRemove(binding)}
          >
            ×
          </button>
        </span>
      </React.Fragment>
    ));

    return (
      <div className={recording ? 'settings-row shortcut recording' : 'settings-row shortcut'}>
        <div className="settings-row-main">
          <div className="settings-row-label">
            {customized && (
              <span className="changed-dot" title={localized('Changed from the default')} />
            )}
            <span className="shortcut-name">{this.props.label}</span>
            {customized && !recording && (
              <button className="btn-bare reset-shortcut" onClick={this._onReset}>
                {localized('Reset')}
              </button>
            )}
          </div>
          <div className="settings-row-controls">
            <div className="values">{value}</div>
            {recording ? (
              <ShortcutRecorder
                placeholder={localized('Press keys')}
                commandLabel={this.props.label}
                takenBy={this._takenBy}
                isBound={this._isBound}
                startsLongerShortcut={this._startsLongerShortcut}
                isOff={this._isOff}
                onAllowSingleKeys={this._onAllowSingleKeys}
                onRecord={this._onRecord}
                onCancel={this._stopRecording}
              />
            ) : (
              <button
                className="btn btn-small add-shortcut"
                ref={this._addButtonRef}
                title={localized('Add a shortcut')}
                onClick={this._onStartRecording}
              >
                + {localized('Add')}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
