import React from 'react';
import {
  Account,
  AccountStore,
  ContactGroup,
  ContactBook,
  Rx,
  Actions,
  DestroyContactGroupTask,
  SyncbackContactGroupTask,
  ChangeContactGroupMembershipTask,
  ContactStore,
  localized,
} from 'mailspring-exports';
import {
  ContactsPerspective,
  Store,
  ContactsPerspectiveForGroup,
  accountContactsPerspective,
  foundInMailPerspective,
  removedSuggestionsPerspective,
} from './Store';
import {
  ScrollRegion,
  OutlineView,
  ListensToFluxStore,
  ListensToObservable,
  IOutlineViewItem,
  AccountColorBar,
} from 'mailspring-component-kit';
import { isEqual } from 'underscore';
import { showGPeopleReadonlyNotice } from './GoogleSupport';

interface ContactsPerspectivesProps {
  accounts: Account[];
  groups: ContactGroup[];
  books: ContactBook[];
  findInMailDisabled: string[];
  removedSuggestions: string[];
  selected: ContactsPerspective;
  onSelect: (item: ContactsPerspective) => void;
}

function perspectiveForGroup(g: ContactGroup): ContactsPerspectiveForGroup {
  return {
    accountId: g.accountId,
    type: 'group',
    groupId: g.id,
    label: g.name,
  };
}

interface OutlineViewForAccountProps {
  account: Account;
  groups: ContactGroup[];
  books: ContactBook[];
  findInMailDisabled: boolean;
  selected: ContactsPerspective | null;
  onSelect: (item: ContactsPerspective) => void;
  collapsed: boolean;
  onCollapseToggled?: () => void;
}

const OutlineViewForAccount = ({
  account,
  groups,
  books,
  selected,
  onSelect,
  findInMailDisabled,
  collapsed,
  onCollapseToggled,
}: OutlineViewForAccountProps) => {
  const items: IOutlineViewItem[] = [];

  if (books.length) {
    items.push({
      id: 'all-contacts',
      name: localized('Contacts'),
      iconName: 'person.png',
      children: [],
      selected: selected && selected.type === 'all',
      onSelect: () => onSelect(accountContactsPerspective(account)),
      shouldAcceptDrop: () => false,
    });

    for (const group of groups) {
      const perspective = perspectiveForGroup(group);
      const isSelectedGroup = selected?.type === 'group' && selected.groupId === group.id;
      items.push({
        id: group.id,
        name: perspective.label,
        iconName: 'label.png',
        children: [],
        selected: isSelectedGroup,
        onSelect: () => onSelect(perspective),
        onEdited: (item, value: string) => {
          if (showGPeopleReadonlyNotice(account.id)) {
            return false;
          }
          Actions.queueTask(SyncbackContactGroupTask.forRenaming(group, value));
        },
        onDelete: () => {
          if (showGPeopleReadonlyNotice(account.id)) {
            return false;
          }
          Actions.queueTask(DestroyContactGroupTask.forRemoving(group));
        },
        onDrop: (item, { dataTransfer }) => {
          const data = JSON.parse(dataTransfer.getData('mailspring-contacts-data'));
          const contacts = data.ids
            .map((i) => Store.filteredContacts().find((c) => c.id === i))
            .filter(Boolean);
          if (!contacts.length) {
            return false;
          }
          if (showGPeopleReadonlyNotice(contacts[0].accountId)) {
            return false;
          }
          Actions.queueTask(
            ChangeContactGroupMembershipTask.forMoving({
              direction: 'add',
              contacts,
              group,
            })
          );
        },
        shouldAcceptDrop: (item, { dataTransfer }) => {
          if (!dataTransfer.types.includes('mailspring-contacts-data')) {
            return false;
          }
          if (isSelectedGroup) {
            return false;
          }
          // We can't inspect the drag payload until drop, so we use a dataTransfer
          // type to encode the account IDs of threads currently being dragged.
          const accountsType = dataTransfer.types.find((t) => t.startsWith('mailspring-accounts='));
          const accountIds = (accountsType || '').replace('mailspring-accounts=', '').split(',');

          return isEqual(accountIds, [perspective.accountId]);
        },
      });
    }
  }

  items.push({
    id: 'found-in-mail',
    name: localized('Found in Mail'),
    iconName: 'inbox.png',
    children: [],
    className: findInMailDisabled ? 'found-in-mail-disabled' : '',
    selected: selected && selected.type === 'found-in-mail',
    shouldAcceptDrop: () => false,
    onSelect: () => onSelect(foundInMailPerspective(account)),
  });

  return (
    <OutlineView
      title={account.label}
      titleColor={AccountColorBar.colorFor(account.id)}
      items={items}
      collapsed={collapsed}
      onCollapseToggled={onCollapseToggled}
      onItemCreated={
        // Microsoft Graph has no contact groups.
        books.length > 0 && !books.some((b) => b.source === 'graph')
          ? (name) => {
              if (showGPeopleReadonlyNotice(account.id)) {
                return false;
              }
              Actions.queueTask(SyncbackContactGroupTask.forCreating(account.id, name));
            }
          : undefined
      }
    />
  );
};

const ContactsPerspectivesWithData: React.FunctionComponent<ContactsPerspectivesProps> = ({
  findInMailDisabled,
  removedSuggestions,
  groups,
  books,
  accounts,
  selected,
  onSelect,
}) => {
  // Kept apart from mail's and calendar's, so hiding an account here leaves its folders and calendars.
  const [collapsedAccounts, setCollapsedAccounts] = React.useState<{
    [accountId: string]: boolean;
  }>(() => AppEnv.savedState.contactsAccountsCollapsed || {});
  const onCollapseToggled = (accountId: string) => {
    const next = { ...collapsedAccounts, [accountId]: !collapsedAccounts[accountId] };
    AppEnv.savedState.contactsAccountsCollapsed = next;
    setCollapsedAccounts(next);
  };
  const collapsible = accounts.length > 1;

  return (
    <ScrollRegion style={{ flex: 1 }} className="contacts-perspective-list">
      <OutlineView
        title={localized('All Accounts')}
        titleColor={AccountColorBar.colorFor()}
        items={[
          {
            id: 'unified',
            name: localized('All Contacts'),
            iconName: 'people.png',
            children: [],
            selected: selected.type === 'unified',
            onSelect: () => onSelect({ type: 'unified' }),
          },
          ...(removedSuggestions.length > 0
            ? [
                {
                  id: 'removed-suggestions',
                  name: removedSuggestionsPerspective().label,
                  iconName: 'trash.png',
                  children: [],
                  selected: selected.type === 'removed-suggestions',
                  onSelect: () => onSelect(removedSuggestionsPerspective()),
                },
              ]
            : []),
        ]}
      />
      {accounts.map((a) => (
        <OutlineViewForAccount
          key={a.id}
          account={a}
          findInMailDisabled={findInMailDisabled.includes(a.id)}
          books={books.filter((b) => b.accountId === a.id)}
          groups={groups.filter((b) => b.accountId === a.id)}
          selected={'accountId' in selected && selected.accountId === a.id ? selected : null}
          onSelect={onSelect}
          collapsed={collapsible && !!collapsedAccounts[a.id]}
          onCollapseToggled={collapsible ? () => onCollapseToggled(a.id) : undefined}
        />
      ))}
    </ScrollRegion>
  );
};

export const ContactPerspectivesList = ListensToObservable(
  ListensToFluxStore(ContactsPerspectivesWithData, {
    stores: [AccountStore, Store],
    getStateFromStores: () => ({
      accounts: AccountStore.accounts(),
      books: Store.books(),
      groups: Store.groups(),
      selected: Store.perspective(),
      onSelect: (s) => Store.setPerspective(s),
    }),
  }),
  {
    getObservable: () => Rx.Observable.fromConfig('core.contacts'),
    getStateFromObservable: () => ({
      findInMailDisabled: AppEnv.config.get('core.contacts.findInMailDisabled'),
      removedSuggestions: ContactStore.removedSuggestions(),
    }),
  }
);

ContactPerspectivesList.displayName = 'ContactPerspectivesList';
ContactPerspectivesList.containerStyles = {
  minWidth: 165,
  maxWidth: 250,
};
