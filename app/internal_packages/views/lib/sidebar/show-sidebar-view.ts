import { Actions, WorkspaceStore } from 'mailspring-exports';
import { allViews } from '../view-registry';
import { showMailForSidebarView } from '../views-nav';
import { sidebarOptionsFor } from './sidebar-options';

// Both belong to the sidebar's switcher (message-list/lib/sidebar-panels.tsx).
export const ACTIVE_PANEL_CONFIG_KEY = 'core.messageListSidebar.panel';
const PARTICIPANTS_PANEL_ID = 'contact';

export function sidebarPanelId(viewId: string) {
  return `view:${viewId}`;
}

/**
 * Brings a sidebar View forward: its panel is chosen in the sidebar's switcher (Participants for
 * a card, which sits among the contact cards), the sidebar is opened if the user had closed it,
 * and the user is taken to their mail. Otherwise the View, and any consent card it needs
 * answered to load, would stay hidden. Pass `json` when a manifest about to be written replaces
 * the one on disk.
 */
export function showSidebarView(viewId: string, json?: any) {
  const manifest = json || allViews().find((v) => v.id === viewId)?.json;
  const { mode } = sidebarOptionsFor({ json: manifest });
  AppEnv.config.set(
    ACTIVE_PANEL_CONFIG_KEY,
    mode === 'panel' ? sidebarPanelId(viewId) : PARTICIPANTS_PANEL_ID
  );
  const sidebar = WorkspaceStore.Location.MessageListSidebar;
  if (
    sidebar &&
    WorkspaceStore.hiddenLocations().some((l: { id: string }) => l.id === sidebar.id)
  ) {
    Actions.toggleWorkspaceLocationHidden(sidebar);
  }
  showMailForSidebarView();
}
