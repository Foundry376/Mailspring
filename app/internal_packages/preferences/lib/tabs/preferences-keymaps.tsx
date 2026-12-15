import React from 'react';
import path from 'path';
import fs from 'fs';

import {
  Flexbox,
  SettingsGroup,
  SettingsNotice,
  SettingsPageHeading,
  SettingsRow,
  Switch,
  TextSelect,
} from 'mailspring-component-kit';
import { localized, localizedReactFragment } from 'mailspring-exports';

import displayedKeybindings, { commandLabels } from './keymaps/displayed-keybindings';
import CommandItem from './keymaps/command-item';
import { ResetRow, confirmReset } from './reset-row';
import {
  readUserKeymap,
  canReadUserKeymap,
  updateUserKeymap,
  resetUserKeymap,
  clearedKeymap,
  restoredKeymap,
  addedBindings,
  findConflicts,
  Conflicts,
  UserKeymap,
} from './keymaps/user-keymap';

import { matchesQuery, matchesKeys, startsLongerShortcut } from './keymaps/shortcut-search';
import { ShortcutRecorder } from './keymaps/shortcut-recorder';
import { renderKeystrokes } from './keymaps/keystrokes';
import { Disposable } from 'event-kit';

export default class PreferencesKeymaps extends React.Component<
  { config: any },
  {
    templates: string[];
    bindings: { [command: string]: string[] };
    userKeymap: UserKeymap;
    keymapReadable: boolean;
    query: string;
    /** The keys pressed in Find by Key, whose commands are listed. */
    keyQuery: string | null;
    /**
     * Modifiers Find by Key looks up without a key: held before a key comes with them, or tapped
     * on their own.
     */
    modifierQuery: string[];
    findingKey: boolean;
  }
> {
  static displayName = 'PreferencesKeymaps';

  _disposable?: Disposable;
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
      modifierQuery: [],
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
    const bindings: { [command: string]: string[] } = {};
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

  _onReset(commands: string[]) {
    updateUserKeymap((keymap) => restoredKeymap(keymap, commands));
  }

  /** The keys or modifiers Find by Key is looking up, as one binding. */
  _keySearch() {
    const { keyQuery, modifierQuery } = this.state;
    return keyQuery || modifierQuery.join('+');
  }

  _isSearching() {
    return !!(this.state.query.trim() || this._keySearch());
  }

  _visibleItems(section: { items: string[][] }) {
    const { query, keyQuery, modifierQuery, bindings } = this.state;
    return section.items.filter(([command, label]) =>
      this._keySearch()
        ? matchesKeys(bindings[command], keyQuery, process.platform, modifierQuery)
        : matchesQuery(label, bindings[command], query, process.platform)
    );
  }

  // Keeps focus on the line: Esc on the page body leaves Preferences (core:pop-sheet).
  _focusSearchAction = () => {
    this._searchActionRef.current.focus();
  };

  _clearKeyQuery = () => {
    this.setState(
      { findingKey: false, keyQuery: null, modifierQuery: [] },
      this._focusSearchAction
    );
  };

  // Lists what the keys so far run, and keeps listening while another key could narrow it.
  _onFindKeys = (keys: string, heldModifiers: string[]) => {
    const listening =
      !keys ||
      heldModifiers.length > 0 ||
      startsLongerShortcut(this.state.bindings, keys, process.platform);
    this.setState(
      { keyQuery: keys || null, modifierQuery: heldModifiers, findingKey: listening },
      listening ? undefined : this._focusSearchAction
    );
  };

  _onFindModifiers = (modifiers: string[]) => {
    this.setState(
      { keyQuery: null, modifierQuery: modifiers, findingKey: false },
      this._focusSearchAction
    );
  };

  // Focus moving away, as when a narrowed row is clicked, ends Find by Key on the keys pressed so
  // far, so the rows stay put under the click.
  _cancelFindByKey = ({ refocus }: { refocus: boolean }) => {
    if (refocus) {
      this._clearKeyQuery();
    } else {
      this.setState({ findingKey: false });
    }
  };

  _onSearchKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && this._keySearch()) {
      event.stopPropagation();
      this._clearKeyQuery();
    }
  };

  _renderSearch() {
    const { query, findingKey } = this.state;
    const found = this._keySearch();
    let field: React.ReactNode;
    if (findingKey) {
      field = (
        <ShortcutRecorder
          placeholder={localized('Press the keys to look up, Esc to cancel')}
          keysLabel={localized('Shortcuts with')}
          onChange={this._onFindKeys}
          onTapModifiers={this._onFindModifiers}
          onCancel={this._cancelFindByKey}
        />
      );
    } else if (found) {
      field = (
        <span className="shortcut-key-query">
          {localized('Shortcuts with')} {renderKeystrokes(found, 0)}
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
          // A press keeps focus in the recorder, whose blur would end Find by Key and swap this
          // button for another before the click.
          <button
            className="btn-bare cancel-find-by-key"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => this._cancelFindByKey({ refocus: true })}
          >
            {localized('Cancel')}
          </button>
        ) : found ? (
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
            {localized('Find by Key')}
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
    const commands = section.items.map(([command]) => command);
    return (
      <SettingsGroup
        key={`section-${section.title}`}
        heading={section.title}
        headingAction={
          !this._isSearching() && (
            <span className="shortcut-section-actions">
              {commands.some((command) => command in this.state.userKeymap) && (
                <button className="btn-bare reset-section" onClick={() => this._onReset(commands)}>
                  {localized('Reset')}
                </button>
              )}
              <button className="btn-bare clear-section" onClick={() => this._onClear(commands)}>
                {localized('Clear')}
              </button>
            </span>
          )
        }
      >
        {items.map(([command, label]) => {
          return (
            <CommandItem
              key={command}
              command={command}
              label={label}
              listedBindings={this.state.bindings}
              customized={command in this.state.userKeymap}
              added={added[command] || []}
              conflicts={Object.fromEntries(
                Object.entries(conflicts[command] || {}).map(([binding, others]) => [
                  binding,
                  others.map((other) => commandLabels[other] || other),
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
    const resetMessage = localized('Reset custom shortcuts?');
    const singleKeysLabel = localized('Allow single-key shortcuts');
    const hasChanges = displayedKeybindings.some((section) =>
      section.items.some(([command]) => command in this.state.userKeymap)
    );

    return (
      <div className="container-keymaps">
        <SettingsPageHeading
          description={
            this.state.keymapReadable ? (
              localizedReactFragment(
                'Pick a default set of shortcuts to start from, then add keys with %@ or remove them with %@. For commands not listed here, or keys like Esc, %@.',
                <strong>+ {localized('Add')}</strong>,
                <strong>×</strong>,
                <a onClick={this._onShowUserKeymaps}>{localized('edit the shortcuts file')}</a>
              )
            ) : (
              <SettingsNotice type="warning">
                <strong>{localized(`Mailspring can't read your shortcuts file`)}</strong>
                <div className="unreadable-keymap-fixes">
                  <button className="btn" onClick={this._onShowUserKeymaps}>
                    {localized('Edit the Shortcuts File')}
                  </button>
                  <button
                    className="btn reset-unreadable-keymap"
                    onClick={() => confirmReset(resetMessage, resetUserKeymap)}
                  >
                    {localized('Reset Custom Shortcuts...')}
                  </button>
                </div>
              </SettingsNotice>
            )
          }
        >
          {localized('Shortcuts')}
        </SettingsPageHeading>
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
              onChange={() => this.props.config.toggle('core.keymapSingleKeys')}
              label={singleKeysLabel}
            />
          </SettingsRow>
          {hasChanges && (
            <ResetRow
              label={localized('Custom shortcuts')}
              hint={localized(
                "Commands you've changed from the defaults, marked with a dot in the list below."
              )}
              message={resetMessage}
              onReset={() => this._onReset(Object.keys(commandLabels))}
            />
          )}
        </SettingsGroup>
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
              <div className="shortcut-no-matches">{localized('No search results')}</div>
            )}
          </section>
        )}
      </div>
    );
  }
}
