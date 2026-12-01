import React, { useEffect, useState } from 'react';
import {
  Account,
  Actions,
  Category,
  CategoryStore,
  ChangeRoleMappingTask,
  imapUtf7,
  localized,
} from 'mailspring-exports';
import {
  ListensToFluxStore,
  SettingsGroup,
  SettingsRow,
  TextSelect,
} from 'mailspring-component-kit';

const SELECTABLE_ROLES = ['inbox', 'sent', 'drafts', 'spam', 'archive', 'trash'];

const decodedPath = ({ path }: Category): string => imapUtf7.decode(path);

// Not `displayName`, which gives "Archive" and "INBOX/Archive" the same name.
const folderName = (category: Category) => {
  const path = decodedPath(category);
  return path === 'INBOX' ? localized('Inbox') : path;
};

const compareFolders = (a: Category, b: Category) => {
  const [pathA, pathB] = [a, b].map((category) => decodedPath(category).toUpperCase());
  if (pathA === pathB) {
    return 0;
  }
  return pathA < pathB ? -1 : 1;
};

interface RoleRowProps {
  account: Account;
  role: string;
  folders: Category[];
}

const RoleRow = ({ account, role, folders }: RoleRowProps) => {
  const label = Category.LocalizedStringForRole[role];
  const current = folders.find((folder) => folder.role === role);
  // Shown until the sync engine next updates the role's folder, even if the choice wasn't applied.
  const [chosenId, setChosenId] = useState<string | null>(null);
  useEffect(() => setChosenId(null), [current]);

  const onChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const { id, path } = folders.find((folder) => folder.id === e.target.value);
    setChosenId(id);
    Actions.queueTask(new ChangeRoleMappingTask({ role, path, accountId: account.id }));
    e.target.blur();
  };

  return (
    <SettingsRow label={label}>
      <TextSelect aria-label={label} value={chosenId ?? current?.id ?? ''} onChange={onChange}>
        {!current && (
          <option value="" disabled>
            {`(${localized('None')})`}
          </option>
        )}
        {folders.map((folder) => (
          <option key={folder.id} value={folder.id}>
            {folderName(folder)}
          </option>
        ))}
      </TextSelect>
    </SettingsRow>
  );
};

interface FolderMappingSectionProps {
  account: Account;
  folders: Category[];
}

const FolderMappingSectionWithFolders = ({ account, folders }: FolderMappingSectionProps) => {
  if (account.rolesAreFixedByServer() || folders.length === 0) {
    return null;
  }
  return (
    <SettingsGroup
      heading={localized('Folder Mapping')}
      description={localized('The folder Mailspring uses for each type of mail.')}
    >
      {SELECTABLE_ROLES.map((role) => (
        <RoleRow key={role} account={account} role={role} folders={folders} />
      ))}
    </SettingsGroup>
  );
};
FolderMappingSectionWithFolders.displayName = 'FolderMappingSection';

export const FolderMappingSection = ListensToFluxStore(FolderMappingSectionWithFolders, {
  stores: [CategoryStore],
  getStateFromStores: ({ account }: { account: Account }) => ({
    folders: CategoryStore.categories(account.id).sort(compareFolders),
  }),
});
