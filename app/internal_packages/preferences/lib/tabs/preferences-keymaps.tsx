import React from 'react';
import path from 'path';
import fs from 'fs';

import {
  Flexbox,
  SettingsGroup,
  SettingsNotice,
  SettingsRow,
  Switch,
  TextSelect,
} from 'mailspring-component-kit';
import { localized, localizedReactFragment } from 'mailspring-exports';

import displayedKeybindings from './keymaps/displayed-keybindings';
import CommandItem from './keymaps/command-item';
import { ResetRow } from './reset-row';
import { confirm } from './confirm';
import {
  readUserKeymap,
  canReadUserKeymap,
  updateUserKeymap,
  resetUserKeymap,
  clearedKeymap,
  addedBindings,
  findConflicts,
  Conflicts,
  UserKeymap,
} from './keymaps/user-keymap';

const LABELS: { [command: string]: string } = Object.fromEntries(
  displayedKeybindings.flatMap((section) =>
    section.items.map(([command, label]) => [command, label])
  )
);
import { matchesQuery, runsOnKey } from './keymaps/shortcut-search';
import { ShortcutRecorder } from './keymaps/shortcut-recorder';
import { renderKeystrokes } from './keymaps/keystrokes';
import { Disposable } from 'event-kit';

export default class PreferencesKeymaps extends React.Component<
  { config: any },
  {
    templates: string[];
    bindings: { [command: string]: [] };
    userKeymap: UserKeymap;
    keymapReadable: boolean;
    query: string;
    /** The key whose commands are listed, after Find by key. */
    keyQuery: string | null;
    findingKey: boolean;
  }
> {
  static displayName = 'PreferencesKeymaps';

  _disposable?: Disposable;
  /** The line's Find by key or Clear button, whichever is showing. */
  _searchActionRef = React.createRef<HTMLButtonElement>();

  constructor(props) {
    super(props);
    this.state = {
      templates: [],
      bindings: this._getStateFromKeymaps(),
      userKeymap: readUserKeymap(AppEnv.keymaps.getUserKeymapPath()),
      keymapReadable: canReadUserKeymap(AppEnv.keymaps.getUserKeymapPath()),
      query: '',
      keyQuery: null,
      findingKey: false,
    };
    this._loadTemplates();
  }

  componentDidMount() {
    this._disposable = AppEnv.keymaps.onDidReloadKeymap(() => {
      this.setState({
        bindings: this._getStateFromKeymaps(),
        userKeymap: readUserKeymap(AppEnv.keymaps.getUserKeymapPath()),
        keymapReadable: canReadUserKeymap(AppEnv.keymaps.getUserKeymapPath()),
      });
    });
  }

  componentWillUnmount() {
    this._disposable.dispose();
  }

  _getStateFromKeymaps() {
    const bindings: { [command: string]: [] } = {};
    for (const section of displayedKeybindings) {
      for (const [command] of section.items) {
        bindings[command] = AppEnv.keymaps.getBindingsForCommand(command) || [];
      }
    }
    return bindings;
  }

  _loadTemplates() {
    const templatesDir = path.join(AppEnv.getLoadSettings().resourcePath, 'keymaps', 'templates');
    fs.readdir(templatesDir, (err, files) => {
      if (!files || !(files instanceof Array)) return;
      let templates = files.filter((filename) => {
        return path.extname(filename) === '.json';
      });
      templates = templates.map((filename) => {
        return path.parse(filename).name;
      });
      this.setState({ templates: templates });
    });
  }

  // The Custom shortcuts row can't see the changes in an unreadable file, so the warning offers this.
  _onResetUnreadableKeymap = () => {
    if (confirm({ message: localized('Reset custom shortcuts?'), action: localized('Reset') })) {
      resetUserKeymap();
    }
  };

  _onShowUserKeymaps() {
    const keymapsFile = AppEnv.keymaps.getUserKeymapPath();
    if (!fs.existsSync(keymapsFile)) {
      fs.writeFileSync(keymapsFile, '{}');
    }
    require('@electron/remote').shell.showItemInFolder(keymapsFile);
  }

  /** Keys the user added to each command they changed, which the conflict check is about. */
  _addedBindings(all: { [command: string]: string[] }) {
    const added: { [command: string]: string[] } = {};
    for (const command of Object.keys(this.state.userKeymap)) {
      added[command] = addedBindings(
        all[command] || [],
        AppEnv.keymaps.getDefaultBindingsForCommand(command),
        process.platform
      );
    }
    return added;
  }

  _onClear(commands: string[]) {
    updateUserKeymap((keymap) => clearedKeymap(keymap, commands));
  }

  _isSearching() {
    return !!(this.state.query.trim() || this.state.keyQuery);
  }

  _visibleItems(section: { items: string[][] }) {
    const { query, keyQuery, bindings } = this.state;
    return section.items.filter(([command, label]) =>
      keyQuery
        ? runsOnKey(bindings[command], keyQuery, process.platform)
        : matchesQuery(label, bindings[command], query, process.platform)
    );
  }

  // Focus stays in the search line, where Esc clears the key. On the page body, Esc would
  // leave Preferences (core:pop-sheet).
  _focusSearchAction = () => {
    this._searchActionRef.current.focus();
  };

  _clearKeyQuery = () => {
    this.setState({ keyQuery: null }, this._focusSearchAction);
  };

  _onSearchKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && this.state.keyQuery) {
      event.stopPropagation();
      this._clearKeyQuery();
    }
  };

  _renderSearch() {
    const { query, keyQuery, findingKey } = this.state;
    let field: React.ReactNode;
    if (findingKey) {
      field = (
        <ShortcutRecorder
          placeholder={localized('Press the keys to look up, Esc to cancel')}
          onRecord={(key) =>
            this.setState({ keyQuery: key, findingKey: false }, this._focusSearchAction)
          }
          onCancel={({ refocus }) =>
            this.setState({ findingKey: false }, refocus ? this._focusSearchAction : undefined)
          }
        />
      );
    } else if (keyQuery) {
      field = (
        <span className="shortcut-key-query">
          {localized('Runs on')} {renderKeystrokes(keyQuery, 0)}
        </span>
      );
    } else {
      field = (
        <input
          type="search"
          className="shortcut-search-input"
          placeholder={localized('Search commands or keys')}
          value={query}
          onChange={(e) => this.setState({ query: e.target.value })}
        />
      );
    }
    return (
      <Flexbox className="shortcut-search" onKeyDown={this._onSearchKeyDown}>
        {field}
        {findingKey ? (
          <button
            className="btn-bare cancel-find-by-key"
            onClick={() => this.setState({ findingKey: false })}
          >
            {localized('Cancel')}
          </button>
        ) : keyQuery ? (
          <button
            className="btn-bare clear-key-query"
            ref={this._searchActionRef}
            onClick={this._clearKeyQuery}
          >
            {localized('Clear')}
          </button>
        ) : (
          <button
            className="btn find-by-key"
            ref={this._searchActionRef}
            onClick={() => this.setState({ findingKey: true, query: '' })}
          >
            {localized('Find by key')}
          </button>
        )}
      </Flexbox>
    );
  }

  _renderBindingsSection = (
    section: { title: string; items: string[][] },
    conflicts: Conflicts,
    added: { [command: string]: string[] }
  ) => {
    const items = this._visibleItems(section);
    if (items.length === 0) {
      return null;
    }
    return (
      <SettingsGroup
        key={`section-${section.title}`}
        heading={section.title}
        headingAction={
          !this._isSearching() && (
            <button
              className="btn-bare clear-section"
              onClick={() => this._onClear(section.items.map(([command]) => command))}
            >
              {localized('Clear')}
            </button>
          )
        }
      >
        {items.map(([command, label]) => {
          return (
            <CommandItem
              key={command}
              command={command}
              label={label}
              bindings={this.state.bindings[command]}
              customized={command in this.state.userKeymap}
              added={added[command] || []}
              conflicts={Object.fromEntries(
                Object.entries(conflicts[command] || {}).map(([binding, others]) => [
                  binding,
                  others.map((other) => LABELS[other] || other),
                ])
              )}
              singleKeysOff={!this.props.config.get('core.keymapSingleKeys')}
            />
          );
        })}
      </SettingsGroup>
    );
  };

  render() {
    const all = AppEnv.keymaps.getBindingsForAllCommands();
    const added = this._addedBindings(all);
    const conflicts = findConflicts(all, added, process.platform);
    const conflictCount = Object.keys(added).reduce(
      (count, command) => count + added[command].filter((b) => conflicts[command]?.[b]).length,
      0
    );
    const renderSection = (section) => this._renderBindingsSection(section, conflicts, added);
    const setLabel = localized('Default shortcut set');
    const singleKeysLabel = localized('Allow single-key shortcuts');
    const hasChanges = displayedKeybindings.some((section) =>
      section.items.some(([command]) => command in this.state.userKeymap)
    );

    return (
      <div className="container-keymaps">
        {/* How to use the page doesn't help while changes to it can't be saved. */}
        {this.state.keymapReadable ? (
          <SettingsNotice>
            {localizedReactFragment(
              'Pick a default set of shortcuts to start from, then add keys with %@ or remove them with %@. For commands not listed here, or keys like Esc, %@.',
              <strong>+ {localized('Add')}</strong>,
              <strong>×</strong>,
              <a onClick={this._onShowUserKeymaps}>{localized('edit the shortcuts file')}</a>
            )}
          </SettingsNotice>
        ) : (
          <SettingsNotice type="warning">
            <strong>{localized(`Mailspring can't read your shortcuts file`)}</strong>
            <div className="unreadable-keymap-fixes">
              <button className="btn" onClick={this._onShowUserKeymaps}>
                {localized('Edit the Shortcuts File')}
              </button>
              <button
                className="btn reset-unreadable-keymap"
                onClick={this._onResetUnreadableKeymap}
              >
                {localized('Reset Custom Shortcuts...')}
              </button>
            </div>
          </SettingsNotice>
        )}
        <SettingsGroup>
          <SettingsRow
            label={setLabel}
            hint={localized(
              "Start from the shortcuts of an email client you're used to, just Mailspring's own, or none at all."
            )}
          >
            <TextSelect
              aria-label={setLabel}
              value={this.props.config.get('core.keymapTemplate')}
              onChange={(event) => this.props.config.set('core.keymapTemplate', event.target.value)}
            >
              {this.state.templates
                .filter((template) => template !== 'None')
                .map((template) => (
                  <option key={template} value={template}>
                    {template}
                  </option>
                ))}
              {/* The keymap loads no set for an empty value, leaving Mailspring's own keys. */}
              <option value="">Mailspring</option>
              <option value="None">{localized('None')}</option>
            </TextSelect>
          </SettingsRow>
          <SettingsRow
            label={singleKeysLabel}
            hint={localized(
              "Shortcuts that are a single letter, number or symbol, like E to archive, can be turned off so stray key presses don't run commands, for example, while dictating."
            )}
          >
            <Switch
              checked={!!this.props.config.get('core.keymapSingleKeys')}
              onChange={() =>
                this.props.config.set(
                  'core.keymapSingleKeys',
                  !this.props.config.get('core.keymapSingleKeys')
                )
              }
              label={singleKeysLabel}
            />
          </SettingsRow>
          {hasChanges && (
            <ResetRow
              label={localized('Custom shortcuts')}
              hint={localized(
                "Commands you've changed from the defaults, marked with a dot in the list below."
              )}
              message={localized('Reset custom shortcuts?')}
              onReset={resetUserKeymap}
            />
          )}
        </SettingsGroup>
        {/* Every change to the list would be refused until the file is fixed. */}
        {this.state.keymapReadable && (
          <section>
            {conflictCount > 0 && (
              <SettingsNotice type="warning">
                {conflictCount === 1
                  ? localized('1 shortcut you added also runs another command.')
                  : localized('%@ shortcuts you added also run other commands.', conflictCount)}
              </SettingsNotice>
            )}
            {this._renderSearch()}
            <div className="shortcut-sections">{displayedKeybindings.map(renderSection)}</div>
            {displayedKeybindings.every((section) => this._visibleItems(section).length === 0) && (
              <div className="shortcut-no-matches">{localized('No results')}</div>
            )}
          </section>
        )}
      </div>
    );
  }
}
