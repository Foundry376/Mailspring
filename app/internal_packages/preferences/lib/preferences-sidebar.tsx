import React from 'react';
import { ipcRenderer } from 'electron';
import { ListensToFluxStore, OutlineView, SVGIcons } from 'mailspring-component-kit';
import {
  Account,
  AccountStore,
  Actions,
  DOMUtils,
  OnlineStatusStore,
  PreferencesUIStore,
  PreferencesUIStoreTab,
  localized,
} from 'mailspring-exports';
import { AccountIcon } from './account-icon';
import { accountStatus, warningStatus } from './account-status';

const ICONS_BY_TAB_ID = {
  General: SVGIcons.Settings,
  Subscription: SVGIcons.PersonCircle,
  Appearance: SVGIcons.Palette,
  Notifications: SVGIcons.BellOutline,
  Mail: SVGIcons.EnvelopeOutline,
  Shortcuts: SVGIcons.Keyboard,
  'Mail Rules': SVGIcons.Split,
  AI: SVGIcons.Sparkle,
  MCP: SVGIcons.Plug,
  Signatures: SVGIcons.Signature,
  Templates: SVGIcons.Template,
};

interface PreferencesSidebarProps {
  tabs: PreferencesUIStoreTab[];
  tabWarnings: { [tabId: string]: string };
  accounts: Account[];
  offlineAccountIds: string[];
  selection: {
    accountId: string;
    tabId: string;
  };
}

const PreferencesSectionList = ({
  tabs,
  tabWarnings,
  accounts,
  offlineAccountIds,
  selection,
}: PreferencesSidebarProps) => (
  <nav className="preferences-sidebar" aria-label={localized('Preferences')}>
    <OutlineView
      items={tabs
        .filter(({ tabId }) => tabId !== 'Account')
        .map(({ tabId, displayName, icon }) => {
          const Icon = icon || ICONS_BY_TAB_ID[tabId] || SVGIcons.Settings;
          return {
            id: tabId,
            name: displayName,
            icon: <Icon />,
            status: tabWarnings[tabId] ? warningStatus(tabWarnings[tabId]) : undefined,
            children: [],
            selected: tabId === selection.tabId,
            onSelect: () => Actions.switchPreferencesTab(tabId),
          };
        })}
    />
    <OutlineView
      title={localized('Accounts')}
      items={accounts.map((account) => ({
        id: account.id,
        name: account.label,
        icon: <AccountIcon provider={account.provider} size={16} />,
        status: accountStatus(account, offlineAccountIds.includes(account.id)),
        children: [],
        selected: selection.tabId === 'Account' && selection.accountId === account.id,
        onSelect: ({ id }) => Actions.switchPreferencesTab('Account', { accountId: id }),
      }))}
      onReorderItem={({ id }, _startIdx, endIdx) => Actions.reorderAccount(id, endIdx)}
    />
    <OutlineView
      items={[
        {
          id: 'add-account',
          name: localized('Add Account'),
          icon: <SVGIcons.PlusOutline />,
          children: [],
          onSelect: () => ipcRenderer.send('command', 'application:add-account'),
        },
      ]}
    />
  </nav>
);

export const PreferencesSidebar = ListensToFluxStore(PreferencesSectionList, {
  stores: [PreferencesUIStore, AccountStore, OnlineStatusStore],
  getStateFromStores: () => ({
    tabs: PreferencesUIStore.tabs(),
    tabWarnings: PreferencesUIStore.tabWarnings(),
    selection: PreferencesUIStore.selection(),
    accounts: AccountStore.accounts(),
    offlineAccountIds: OnlineStatusStore.offlineAccountIds(),
  }),
});
PreferencesSidebar.displayName = 'PreferencesSidebar';
PreferencesSidebar.containerStyles = {
  minWidth: DOMUtils.getWorkspaceCssNumberProperty('account-sidebar-min-width', 165),
  maxWidth: DOMUtils.getWorkspaceCssNumberProperty('account-sidebar-max-width', 250),
};
