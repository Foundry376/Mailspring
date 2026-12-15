import { ComponentRegistry, WorkspaceStore, localized } from 'mailspring-exports';
import { ViewManifest, ViewRegistryEvents, ViewsChange, allViews } from './view-registry';
import { ViewsNavStore } from './views-nav';
import { ViewPageRoot, ViewsRoot } from './views-root';
import { createSidebarViewComponent } from './sidebar-view';
import { ACTIVE_PANEL_CONFIG_KEY, showSidebarView } from './sidebar/show-sidebar-view';
import { ViewsNavRailSection } from './nav/views-nav-rail';
import { PinViewButton } from './nav/pin-view-button';
import { ShareViewButton, registerInstallLinks, unregisterInstallLinks } from './sharing';
import { startTrackingBadges, stopTrackingBadges } from './nav/badges';
import { reloadMountedView, hostsFor } from './authoring/hosts';
import { watchViewFolders } from './authoring/watcher';
import { ViewAuthoring } from './authoring';
import {
  openPanelForNewView,
  registerAuthoringPanel,
  unregisterAuthoringPanel,
} from './authoring-panel';
import { captureThumbnailsOnRender } from './home/thumbnails';

let sidebarComponents = [];
let registeredSignature = '';
let unwatch: () => void = null;
let commands: { dispose(): void } = null;
let stopThumbnails: () => void = null;

function unregisterViews() {
  sidebarComponents.forEach((component) => ComponentRegistry.unregister(component));
  sidebarComponents = [];
}

// What the registered sidebar Views depend on. Re-registering only when it changes keeps
// mounted sidebar Views alive across code-only edits, which reload in place instead.
function registrationSignature(views: ViewManifest[]) {
  return JSON.stringify(
    views.map((v) => [v.id, v.name, v.placement, v.json && v.json.sidebar, v.permissions])
  );
}

/**
 * Registers the MessageListSidebar component for each thread-sidebar View. Page Views are
 * listed by the nav rail's Views section, which follows the registry itself. Runs at
 * activation and again whenever the set of Views or their manifests change.
 */
function registerViews() {
  const views = allViews();
  const signature = registrationSignature(views);
  if (signature === registeredSignature) return;
  registeredSignature = signature;
  unregisterViews();

  sidebarComponents = views
    .filter((view) => view.placement === 'thread-sidebar')
    .map((view) => createSidebarViewComponent(view));
  sidebarComponents.forEach((component) =>
    ComponentRegistry.register(
      component,
      (component as any).sidebarPanel
        ? { role: 'MessageListSidebar:Panel' }
        : { location: WorkspaceStore.Location.MessageListSidebar }
    )
  );
}

function firstSidebarPanel() {
  return sidebarComponents.map((component) => component.sidebarPanel).find(Boolean);
}

// The user's first panel View replaces whichever sidebar panel they had chosen, so it shows
// beside the next thread they open. Later ones leave their choice alone.
function registerChangedViews() {
  const hadPanel = !!firstSidebarPanel();
  registerViews();
  const panel = firstSidebarPanel();
  if (panel && !hadPanel) AppEnv.config.set(ACTIVE_PANEL_CONFIG_KEY, panel.id);
}

// A sidebar View has no thread to show on the ViewPage sheet, so it would be blank there.
function leavePageOfSidebarView() {
  const viewId = ViewsNavStore.viewId();
  const view = viewId && allViews().find((v) => v.id === viewId);
  if (view && view.placement === 'thread-sidebar') showSidebarView(view.id);
}

// Structural changes may add, remove or re-place Views; re-registering a sidebar component
// remounts it, so it loads the new code by itself. Everything else reloads in place.
export function onViewsChanged({ viewIds, structural }: ViewsChange) {
  if (structural) {
    registerChangedViews();
    leavePageOfSidebarView();
  }
  viewIds.forEach((id) => reloadMountedView(id));
}

function reloadFocusedViews() {
  const viewId = ViewsNavStore.focusedPageViewId();
  if (viewId) reloadMountedView(viewId);
  // Sidebar Views are visible alongside any perspective.
  allViews()
    .filter((v) => v.placement === 'thread-sidebar' && hostsFor(v.id).length)
    .forEach((v) => reloadMountedView(v.id));
}

// Starts a new View without leaving the mailbox. The agent is told it was started from the
// sidebar, so it builds one for there unless asked for something else.
function createSidebarView() {
  openPanelForNewView('thread-sidebar').catch((err) => {
    AppEnv.showErrorDialog({ title: localized('Views'), message: err.message });
  });
}

// Back from a thread a View opened returns to that View, so it's named after the View.
function viewPageBackTitle() {
  const viewId = ViewsNavStore.viewId();
  const view = viewId && allViews().find((v) => v.id === viewId);
  return view ? view.name : localized('Views');
}

export function activate() {
  // `list` is the only mode, whatever the user's reading-pane preference: focusing a thread
  // from a View then pushes the Thread sheet over it, with the standard toolbar and Back.
  // No mailbox sidebar: Views are a section of their own, switched from the nav rail.
  // The home is the root sheet and each View is pushed over it, so the toolbar's Back button
  // leads from a View to the home and from a thread to its View.
  WorkspaceStore.defineSheet(
    'Views',
    { root: true, backTitle: () => localized('Views') },
    { list: ['ViewContent'] }
  );
  WorkspaceStore.defineSheet(
    'ViewPage',
    { backTitle: viewPageBackTitle },
    { list: ['ViewPageContent'] }
  );
  ComponentRegistry.register(ViewsRoot, { location: WorkspaceStore.Location.ViewContent });
  ComponentRegistry.register(ViewPageRoot, { location: WorkspaceStore.Location.ViewPageContent });
  ComponentRegistry.register(PinViewButton, {
    location: WorkspaceStore.Location.ViewPageContent.Toolbar,
  });
  ComponentRegistry.register(ShareViewButton, {
    location: WorkspaceStore.Location.ViewPageContent.Toolbar,
  });
  registerInstallLinks();
  registerAuthoringPanel();
  ComponentRegistry.register(ViewsNavRailSection, { role: 'NavRail:Section' });
  stopThumbnails = captureThumbnailsOnRender();

  startTrackingBadges();
  registeredSignature = '';
  registerViews();
  ViewRegistryEvents.on('changed', onViewsChanged);

  commands = AppEnv.commands.add(document.body, {
    'views:reload-view': reloadFocusedViews,
    'views:show-home': () => ViewsNavStore.showHome(),
    'views:create-sidebar-view': createSidebarView,
  });

  if (AppEnv.inDevMode()) {
    unwatch = watchViewFolders();
    // `$m.ViewAuthoring` in the DevTools console: applyRevision, reloadView, getDiagnostics…
    (window as any).$m.ViewAuthoring = ViewAuthoring;
  }
}

export function deactivate() {
  stopTrackingBadges();
  ViewRegistryEvents.removeListener('changed', onViewsChanged);
  if (unwatch) unwatch();
  if (commands) commands.dispose();
  unwatch = null;
  commands = null;
  unregisterViews();
  registeredSignature = '';
  if (stopThumbnails) stopThumbnails();
  stopThumbnails = null;
  ComponentRegistry.unregister(ViewsNavRailSection);
  ComponentRegistry.unregister(ViewsRoot);
  ComponentRegistry.unregister(ViewPageRoot);
  ComponentRegistry.unregister(PinViewButton);
  ComponentRegistry.unregister(ShareViewButton);
  unregisterInstallLinks();
  unregisterAuthoringPanel();
}
