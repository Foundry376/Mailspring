import fs from 'fs';
import path from 'path';
import {
  Actions,
  ComponentRegistry,
  FocusedPerspectiveStore,
  MessageStore,
  WorkspaceStore,
} from 'mailspring-exports';
import { openView } from '../lib/authoring';
import { createUnbuiltView, deleteViewFiles, writeView } from '../lib/authoring/revisions';
import { onViewsChanged } from '../lib/main';
import { installDir } from '../lib/view-registry';
import { ViewsNavStore, showMailForSidebarView } from '../lib/views-nav';
import { showSidebarView } from '../lib/sidebar/show-sidebar-view';
import { needsConversation } from '../lib/authoring-panel/authoring-panel';

const VIEW = 'spec-placement';

const writeAs = (placement: string) =>
  writeView(VIEW, {
    manifest: { name: 'Spec', placement },
    files: { 'View.jsx': 'export default () => null;\n' },
  });

// The spec window has no mail sheets: WorkspaceStore defines them only in the main window.
function useMailSheets() {
  const { Sheet } = WorkspaceStore;
  const { Threads, Thread } = Sheet;
  beforeEach(function () {
    Object.assign(Sheet, { Threads: { id: 'Threads' }, Thread: { id: 'Thread' } });
  });
  afterEach(function () {
    Object.assign(Sheet, { Threads, Thread });
  });
}

describe('a View whose placement changes', function () {
  useMailSheets();

  beforeEach(function () {
    spyOn(ComponentRegistry, 'register');
    spyOn(ComponentRegistry, 'unregister');
    spyOn(ViewsNavStore, 'showView');
    spyOn(FocusedPerspectiveStore, 'showMail');
    spyOn(AppEnv.config, 'set');
    createUnbuiltView(VIEW, 'Spec');
  });

  afterEach(function () {
    deleteViewFiles(VIEW);
    expect(fs.existsSync(path.join(installDir(), VIEW))).toBe(false);
    onViewsChanged({ viewIds: [], structural: true });
  });

  it("doesn't open an unbuilt View as a page when its first revision is for the sidebar", function () {
    expect(openView(VIEW, { placement: 'thread-sidebar' })).toBe(false);
    expect(ViewsNavStore.showView).not.toHaveBeenCalled();
  });

  it('opens an unbuilt View whose first revision is a page', function () {
    expect(openView(VIEW, { placement: 'page' })).toBe(true);
    expect(ViewsNavStore.showView).toHaveBeenCalledWith(VIEW);
  });

  it('leaves the page of a View that became a sidebar View for the mail', function () {
    spyOn(ViewsNavStore, 'viewId').andReturn(VIEW);
    writeAs('page');
    onViewsChanged({ viewIds: [VIEW], structural: true });
    expect(FocusedPerspectiveStore.showMail).not.toHaveBeenCalled();
    writeAs('thread-sidebar');
    onViewsChanged({ viewIds: [VIEW], structural: true });
    expect(FocusedPerspectiveStore.showMail).toHaveBeenCalled();
  });

  it('asks for a conversation until one is open beside a sidebar View', function () {
    const thread = spyOn(MessageStore, 'thread').andReturn(null);
    spyOn(WorkspaceStore, 'topSheet').andReturn(WorkspaceStore.Sheet.Threads);
    spyOn(WorkspaceStore, 'layoutMode').andReturn('split');
    const session = (status?: string) =>
      ({ viewId: VIEW, revisions: status ? [{ revision: 1, status }] : [] }) as any;

    writeAs('page');
    expect(needsConversation(session('ok'))).toBe(false);
    writeAs('thread-sidebar');
    expect(needsConversation(session())).toBe(false);
    expect(needsConversation(session('failed'))).toBe(false);
    expect(needsConversation(session('applying'))).toBe(true);
    expect(needsConversation(session('ok'))).toBe(true);
    thread.andReturn({ id: 't1' });
    expect(needsConversation(session('ok'))).toBe(false);
  });
});

describe('showSidebarView', function () {
  useMailSheets();

  let hidden: { id: string }[];
  const sidebar = { id: 'MessageListSidebar' } as any;
  const { MessageListSidebar } = WorkspaceStore.Location;

  beforeEach(function () {
    hidden = [];
    WorkspaceStore.Location.MessageListSidebar = sidebar;
    spyOn(AppEnv.config, 'set');
    spyOn(Actions, 'toggleWorkspaceLocationHidden');
    spyOn(WorkspaceStore, 'hiddenLocations').andCallFake(() => hidden);
    spyOn(WorkspaceStore, 'topSheet').andReturn(WorkspaceStore.Sheet.Thread);
  });

  afterEach(function () {
    WorkspaceStore.Location.MessageListSidebar = MessageListSidebar;
  });

  it('chooses the panel of a View that is about to be written as one', function () {
    showSidebarView(VIEW, { placement: 'thread-sidebar', sidebar: { mode: 'panel' } });
    expect(AppEnv.config.set).toHaveBeenCalledWith('core.messageListSidebar.panel', `view:${VIEW}`);
    expect(Actions.toggleWorkspaceLocationHidden).not.toHaveBeenCalled();
  });

  it('chooses Participants for a card, which sits among the contact cards', function () {
    showSidebarView(VIEW, { placement: 'thread-sidebar', sidebar: { mode: 'card' } });
    expect(AppEnv.config.set).toHaveBeenCalledWith('core.messageListSidebar.panel', 'contact');
  });

  it('opens the sidebar when the user had closed it', function () {
    hidden = [{ id: sidebar.id }];
    showSidebarView(VIEW, { placement: 'thread-sidebar' });
    expect(Actions.toggleWorkspaceLocationHidden).toHaveBeenCalledWith(sidebar);
  });
});

describe('showMailForSidebarView', function () {
  useMailSheets();

  let top: any;
  let perspectiveSheet: any;

  beforeEach(function () {
    top = { id: 'Calendar' };
    perspectiveSheet = WorkspaceStore.Sheet.Threads;
    spyOn(WorkspaceStore, 'topSheet').andCallFake(() => top);
    spyOn(WorkspaceStore, 'layoutMode').andReturn('split');
    spyOn(MessageStore, 'thread').andReturn({ id: 't1' });
    spyOn(FocusedPerspectiveStore, 'current').andReturn({ sheet: () => perspectiveSheet });
    spyOn(FocusedPerspectiveStore, 'showMail');
    spyOn(Actions, 'focusDefaultMailboxPerspectiveForAccounts');
  });

  it('returns to the mailbox from another section', function () {
    showMailForSidebarView();
    expect(FocusedPerspectiveStore.showMail).toHaveBeenCalled();
  });

  it('stays put when a conversation is already open', function () {
    top = WorkspaceStore.Sheet.Threads;
    showMailForSidebarView();
    top = WorkspaceStore.Sheet.Thread;
    showMailForSidebarView();
    expect(FocusedPerspectiveStore.showMail).not.toHaveBeenCalled();
  });

  it('opens the inbox when the mailbox last showing was Drafts', function () {
    perspectiveSheet = { id: 'Drafts' };
    showMailForSidebarView();
    expect(FocusedPerspectiveStore.showMail).not.toHaveBeenCalled();
    expect(Actions.focusDefaultMailboxPerspectiveForAccounts).toHaveBeenCalled();
  });
});
