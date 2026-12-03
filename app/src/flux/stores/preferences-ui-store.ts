import { ipcRenderer } from 'electron';
import _ from 'underscore';
import MailspringStore from 'mailspring-store';
import { AccountStore } from './account-store';
import WorkspaceStore from './workspace-store';
import FocusedPerspectiveStore from './focused-perspective-store';
import * as Actions from '../actions';

const MAIN_TAB_ITEM_ID = 'General';

export class PreferencesUIStoreTab {
  order: number;
  tabId: string;
  displayName: string;
  componentClassFn: () => any;

  constructor(opts: {
    tabId: string;
    displayName: string;
    componentClassFn: () => any;
    order?: number;
  }) {
    this.tabId = opts.tabId;
    this.componentClassFn = opts.componentClassFn;
    this.displayName = opts.displayName;
    this.order = opts.order || Infinity;
  }
}

class _PreferencesUIStore extends MailspringStore {
  _tabs: PreferencesUIStoreTab[] = [];
  _selection = {
    tabId: null,
    accountId: null,
  };

  constructor() {
    super();

    const perspective = FocusedPerspectiveStore.current();
    this._selection = {
      tabId: null,
      accountId: perspective['account'] ? perspective['account'].id : null,
    };

    this.setupListeners();
  }

  get TabItem() {
    return PreferencesUIStoreTab;
  }

  _triggerDebounced = _.debounce(() => this.trigger(), 20);

  setupListeners() {
    if (AppEnv.isMainWindow()) {
      this.listenTo(Actions.openPreferences, this.openPreferences);
      ipcRenderer.on('open-preferences', this.openPreferences);

      this.listenTo(Actions.switchPreferencesTab, this.switchPreferencesTab);
    }

    AppEnv.commands.add(document.body, 'core:show-keybindings', () => {
      Actions.openPreferences();
      Actions.switchPreferencesTab('Shortcuts');
    });
  }

  tabs() {
    return this._tabs;
  }

  selection() {
    return this._selection;
  }

  openPreferences = () => {
    ipcRenderer.send('command', 'application:show-main-window');
    if (WorkspaceStore.rootSheet() !== WorkspaceStore.Sheet.Preferences) {
      Actions.selectRootSheet(WorkspaceStore.Sheet.Preferences);
    }
  };

  manageAccounts = () => {
    const { accountIds } = FocusedPerspectiveStore.current();
    const accountId = accountIds.length === 1 ? accountIds[0] : AccountStore.accounts()[0].id;
    Actions.switchPreferencesTab('Account', { accountId });
    Actions.openPreferences();
  };

  switchPreferencesTab = (tabId: string, options: { accountId?: string } = {}) => {
    const accountId = options.accountId || this._selection.accountId;
    // Another page replaces the open one, which can ask to stay, as a section can.
    const leaving = tabId !== this._selection.tabId || accountId !== this._selection.accountId;
    if (
      leaving &&
      WorkspaceStore.rootSheet() === WorkspaceStore.Sheet.Preferences &&
      !WorkspaceStore.mayLeaveSection()
    ) {
      return;
    }
    // A new object, so a listener can compare it with the last one.
    this._selection = { tabId, accountId };
    this.trigger();
  };

  /*
  Public: Register a new top-level section to preferences

  - `tabItem` a `PreferencesUIStore.TabItem` object
    schema definitions on the PreferencesUIStore.Section.MySectionId
    - `tabId` A unique name to access the Section by
    - `displayName` The display name. This may go through i18n.
    - `component` The Preference section's React Component.

  Most Preference sections include an area where a {PreferencesForm} is
  rendered. This is a type of {GeneratedForm} that uses the schema passed
  into {PreferencesUIStore::registerPreferences}

  */
  registerPreferencesTab = (tabItem: PreferencesUIStoreTab) => {
    this._tabs = _.sortBy([...this._tabs, tabItem], 'order');
    if (tabItem.tabId === MAIN_TAB_ITEM_ID) {
      this._selection.tabId = tabItem.tabId;
    }
    this._triggerDebounced();
  };

  unregisterPreferencesTab = (tabItemOrId: string | PreferencesUIStoreTab) => {
    this._tabs = this._tabs.filter((s) => s.tabId !== tabItemOrId && s !== tabItemOrId);
    this._triggerDebounced();
  };
}

export const PreferencesUIStore = new _PreferencesUIStore();
