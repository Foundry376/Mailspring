import React from 'react';
import { ipcRenderer } from 'electron';
import { ListensToFluxStore, OutlineView, RetinaImg, SVGIcons } from 'mailspring-component-kit';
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
import { accountStatus } from './account-status';

const ICONS_BY_TAB_ID = {
  General: SVGIcons.Settings,
  Accounts: SVGIcons.AtSign,
  Subscription: SVGIcons.PersonCircle,
  Appearance: SVGIcons.Palette,
  Notifications: SVGIcons.BellOutline,
  Mail: SVGIcons.EnvelopeOutline,
  Shortcuts: SVGIcons.Keyboard,
  'Mail Rules': SVGIcons.Split,
  MCP: SVGIcons.Plug,
  Signatures: SVGIcons.Signature,
  Folders: SVGIcons.Folder,
  Templates: SVGIcons.FileText,
};

interface PreferencesSidebarProps {
  tabs: PreferencesUIStoreTab[];
  accounts: Account[];
  offlineAccountIds: string[];
  selection: {
    accountId: string;
    tabId: string;
  };
}

const AccountIcon = ({ provider }: { provider: string }) => (
  <RetinaImg
    name={`ic-settings-account-${provider}.png`}
    fallback="ic-settings-account-imap.png"
    mode={RetinaImg.Mode.ContentPreserve}
    style={{ width: 16, height: 16 }}
  />
);

const PreferencesSectionList = ({
  tabs,
  accounts,
  offlineAccountIds,
  selection,
}: PreferencesSidebarProps) => (
  <nav className="preferences-sidebar" aria-label={localized('Preferences')}>
    <OutlineView
      items={tabs
        .filter(({ tabId }) => tabId !== 'Account')
        .map(({ tabId, displayName }) => {
          const Icon = ICONS_BY_TAB_ID[tabId] || SVGIcons.Settings;
          return {
            id: tabId,
            name: displayName,
            icon: <Icon />,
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
        icon: <AccountIcon provider={account.provider} />,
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
          icon: <SVGIcons.Plus size={16} />,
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
