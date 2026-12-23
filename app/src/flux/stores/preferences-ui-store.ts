import type { ComponentType } from 'react';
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
  icon?: ComponentType;

  /**
   * `icon` is the component drawn beside the tab's name in the sidebar, 16px and in
   * `currentColor` like the icons in `SVGIcons`. A tab without one gets the icon the
   * sidebar knows for its `tabId`, or else the settings cog.
   */
  constructor(opts: {
    tabId: string;
    displayName: string;
    componentClassFn: () => any;
    order?: number;
    icon?: ComponentType;
  }) {
    this.tabId = opts.tabId;
    this.componentClassFn = opts.componentClassFn;
    this.displayName = opts.displayName;
    this.icon = opts.icon;
    this.order = opts.order || Infinity;
  }
}

class _PreferencesUIStore extends MailspringStore {
  _tabs: PreferencesUIStoreTab[] = [];
  _tabWarnings: { [tabId: string]: string } = {};
  _selection: { tabId: string; accountId: string; itemId?: string } = {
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
      this.listenTo(WorkspaceStore, this._onWorkspaceChanged);
    }

    AppEnv.commands.add(document.body, 'core:show-keybindings', () => {
      Actions.openPreferences();
      Actions.switchPreferencesTab('Shortcuts');
    });
    AppEnv.commands.add(document.body, 'window:launch-theme-picker', () => {
      Actions.openPreferences();
      Actions.switchPreferencesTab('Appearance');
    });
  }

  tabs() {
    return this._tabs;
  }

  selection() {
    return this._selection;
  }

  tabWarnings() {
    return this._tabWarnings;
  }

  setTabWarning = (tabId: string, warning: string | null) => {
    if ((this._tabWarnings[tabId] || null) === warning) return;
    const { [tabId]: _previous, ...others } = this._tabWarnings;
    this._tabWarnings = warning ? { ...others, [tabId]: warning } : others;
    this.trigger();
  };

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

  /** `itemId` opens the tab on one of its items, such as a mail rule. Unlike the account, it's
   * forgotten at the next switch or on leaving Preferences. */
  switchPreferencesTab = (tabId: string, options: { accountId?: string; itemId?: string } = {}) => {
    // A new object, so a listener can compare it with the last one.
    this._selection = {
      tabId,
      accountId: options.accountId || this._selection.accountId,
      itemId: options.itemId,
    };
    this.trigger();
  };

  // The notification sets the item, then opens Preferences in the same click, so WorkspaceStore
  // next triggers with Preferences as the root sheet and the item survives.
  _onWorkspaceChanged = () => {
    if (this._selection.itemId && WorkspaceStore.rootSheet() !== WorkspaceStore.Sheet.Preferences) {
      this._selection = { ...this._selection, itemId: undefined };
    }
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
