import React from 'react';
import { act, cleanup, fireEvent, render, RenderResult } from '@testing-library/react';
import { Account, Actions, CategoryStore, ChangeRoleMappingTask, Folder } from 'mailspring-exports';

import { FolderMappingSection } from '../lib/tabs/folder-mapping-section';

describe('FolderMappingSection', function folderMappingSection() {
  let folders: Folder[];
  let view: RenderResult;

  const folder = (id: string, path: string, role?: string) =>
    new Folder({ id, path, role, accountId: 'a' });

  beforeEach(() => {
    folders = [
      folder('sent', 'Sent', 'sent'),
      folder('inbox', 'INBOX', 'inbox'),
      folder('german', 'Entw&APw-rfe'),
      folder('nested', 'INBOX/Archive'),
      folder('archive', 'archive'),
    ];
    // A new array each time, as from the store.
    spyOn(CategoryStore, 'categories').andCallFake((id: string) =>
      id === 'a' ? [...folders] : []
    );
    spyOn(Actions, 'queueTask');
  });

  afterEach(cleanup);

  const open = (overrides: Partial<Account> = {}) => {
    const account = new Account({
      id: 'a',
      provider: 'imap',
      settings: { imap_host: 'imap.example.com' },
      ...overrides,
    } as any);
    view = render(<FolderMappingSection account={account} />);
  };
  const select = (role: string) => view.getByLabelText(role) as HTMLSelectElement;
  const shown = (role: string) => select(role).selectedOptions[0].text;

  it("sends the folder's stored path, not the one it shows", () => {
    open();
    fireEvent.change(select('Drafts'), { target: { value: 'german' } });
    expect(shown('Drafts')).toEqual('Entwürfe');

    const { calls } = Actions.queueTask as any;
    expect(calls.length).toBe(1);
    const [task] = calls[0].args;
    expect(task instanceof ChangeRoleMappingTask).toBe(true);
    expect(task.role).toEqual('drafts');
    expect(task.path).toEqual('Entw&APw-rfe');
    expect(task.accountId).toEqual('a');
  });

  it('lists each folder by its whole path, in order, with the inbox as Inbox', () => {
    open();
    expect([...select('Sent Mail').options].map((option) => option.text)).toEqual([
      'archive',
      'Entwürfe',
      'Inbox',
      'INBOX/Archive',
      'Sent',
    ]);
  });

  it("shows (None), which can't be chosen, for a role with no folder", () => {
    open();
    expect(shown('Trash')).toEqual('(None)');
    expect(select('Trash').selectedOptions[0].disabled).toBe(true);
    expect(shown('Sent Mail')).toEqual('Sent');
  });

  it("shows the chosen folder until the role's folder changes", () => {
    open();
    fireEvent.change(select('Sent Mail'), { target: { value: 'archive' } });
    act(() => {
      CategoryStore.trigger();
    });
    expect(shown('Sent Mail')).toEqual('archive');

    folders = [...folders.slice(1), folder('sent', 'Sent'), folder('other', 'Other', 'sent')];
    act(() => {
      CategoryStore.trigger();
    });
    expect(shown('Sent Mail')).toEqual('Other');
  });

  it("goes back to the role's folder when that's updated without the choice being applied", () => {
    open();
    fireEvent.change(select('Sent Mail'), { target: { value: 'archive' } });

    folders = [folder('sent', 'Sent', 'sent'), ...folders.slice(1)];
    act(() => {
      CategoryStore.trigger();
    });
    expect(shown('Sent Mail')).toEqual('Sent');
  });

  it("leaves the menu after a choice, so typing can't choose another folder", () => {
    open();
    select('Sent Mail').focus();
    fireEvent.change(select('Sent Mail'), { target: { value: 'archive' } });
    expect(document.activeElement).toBe(document.body);
  });

  it('is hidden when the server fixes the roles, and until folders have synced', () => {
    open({ provider: 'gmail' });
    expect(view.container.innerHTML).toEqual('');
    cleanup();

    folders = [];
    open();
    expect(view.container.innerHTML).toEqual('');

    folders = [folder('new', 'New')];
    act(() => {
      CategoryStore.trigger();
    });
    expect(shown('Sent Mail')).toEqual('(None)');
  });
});
