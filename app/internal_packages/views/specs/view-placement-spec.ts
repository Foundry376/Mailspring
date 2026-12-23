import { Actions, FocusedPerspectiveStore, WorkspaceStore } from 'mailspring-exports';
import { openView, showSidebarView } from '../lib/authoring';
import { createUnbuiltView, deleteViewFiles } from '../lib/authoring/revisions';
import { ViewsNavStore } from '../lib/views-nav';

const VIEW = 'spec-placement';

describe('showing a View whose revision is about to be written', function () {
  const { Location, Sheet } = WorkspaceStore;
  const { Thread } = Sheet;
  const { MessageListSidebar } = Location;
  const sidebar = { id: 'MessageListSidebar' } as any;

  beforeEach(function () {
    // Defined only in the main window.
    Location.MessageListSidebar = sidebar;
    Sheet.Thread = { id: 'Thread' } as any;
    spyOn(ViewsNavStore, 'showView');
    spyOn(FocusedPerspectiveStore, 'showMail');
    spyOn(Actions, 'toggleWorkspaceLocationHidden');
    spyOn(AppEnv.config, 'set');
    createUnbuiltView(VIEW, 'Spec');
  });

  afterEach(function () {
    Location.MessageListSidebar = MessageListSidebar;
    Sheet.Thread = Thread;
    deleteViewFiles(VIEW);
  });

  it("opens a page by the revision's placement, not its placeholder's", function () {
    expect(openView(VIEW, { placement: 'thread-sidebar' })).toBe(false);
    expect(ViewsNavStore.showView).not.toHaveBeenCalled();
    expect(openView(VIEW, {})).toBe(true);
    expect(ViewsNavStore.showView).toHaveBeenCalledWith(VIEW);
  });

  it('goes to mail with the panel chosen, or Participants for a card', function () {
    showSidebarView(VIEW, { sidebar: { mode: 'panel' } });
    expect(AppEnv.config.set).toHaveBeenCalledWith('core.messageListSidebar.panel', `view:${VIEW}`);
    showSidebarView(VIEW, {});
    expect(AppEnv.config.set).toHaveBeenCalledWith('core.messageListSidebar.panel', 'contact');
    expect(FocusedPerspectiveStore.showMail).toHaveBeenCalled();
    expect(Actions.toggleWorkspaceLocationHidden).not.toHaveBeenCalled();
  });

  it('keeps a thread opened from another section on screen', function () {
    spyOn(WorkspaceStore, 'topSheet').andReturn(Sheet.Thread);
    showSidebarView(VIEW, {});
    expect(FocusedPerspectiveStore.showMail).not.toHaveBeenCalled();
  });

  it('opens the sidebar if the user had closed it', function () {
    spyOn(WorkspaceStore, 'hiddenLocations').andReturn([{ id: sidebar.id }]);
    showSidebarView(VIEW, {});
    expect(Actions.toggleWorkspaceLocationHidden).toHaveBeenCalledWith(sidebar);
  });

  it('turns the sidebar back on if Preferences had it off', function () {
    spyOn(WorkspaceStore, 'isThreadSidebarEnabled').andReturn(false);
    showSidebarView(VIEW, {});
    expect(AppEnv.config.set).toHaveBeenCalledWith('core.workspace.showMessageListSidebar', true);
  });
});
