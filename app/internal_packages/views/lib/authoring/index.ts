import { Actions, FocusedPerspectiveStore, WorkspaceStore } from 'mailspring-exports';
import { allViews } from '../view-registry';
import { ViewsNavStore } from '../views-nav';
import { reloadMountedView } from './hosts';
import { ViewRevision, revisionOf, writeView } from './revisions';
import { Diagnostic, ViewDiagnostics } from './diagnostics';
import { captureViewPreview } from './preview';
import { ConsentOutcome, declaredGrants, waitForConsent } from '../consent';
import { renderMockScreenshot } from '../mock/mock-render';
import { regenerateStarterPosters } from '../home/starter-posters';

// An agent's revision that asks for new access waits this long for the user to answer the
// consent card before the agent is told it is still waiting.
const CONSENT_TIMEOUT_MS = 10 * 60 * 1000;

export { ViewRevision, Diagnostic, ViewDiagnostics, revisionOf };

/**
 * What the agent is told when a revision is held back. Keeping AI off means the View must be
 * rebuilt without AI; declining the consent card may be about AI or other access.
 */
function consentMessage(consent: Exclude<ConsentOutcome, 'approved'>, usesAI: boolean) {
  if (consent === 'ai-declined') {
    return 'The user kept AI turned off, or stopped waiting for its model. A View that declares "ai" never runs without it. Build a version that works without AI: remove "ai" from the manifest\'s permissions and don\'t call ai.extract, ai.summarize or ai.generate.';
  }
  if (consent === 'declined') {
    return usesAI
      ? 'The user did not allow the access this revision asks for, which includes AI. If the View can work without AI, build it without "ai"; otherwise ask the user which access they are willing to allow.'
      : 'The user did not allow the permissions or network hosts this revision asks for.';
  }
  return usesAI
    ? 'The user has not yet allowed this revision, or AI is not ready for it yet (turned off, or its model still downloading).'
    : 'The user has not yet allowed the permissions or network hosts this revision asks for.';
}

/**
 * Brings a page View on screen. Sidebar Views show whenever a thread is open. Pass `json` when a
 * manifest about to be written replaces the one on disk.
 */
export function openView(viewId: string, json?: any) {
  const view = allViews().find((v) => v.id === viewId);
  if (!view) throw new Error(`No View "${viewId}".`);
  if ((json || view.json).placement === 'thread-sidebar') return false;
  ViewsNavStore.showView(view.id);
  return true;
}

/**
 * Takes the user to their mail with the View chosen in the sidebar's switcher, so it and any
 * consent card it needs answered are visible beside a thread. Card Views are in Participants.
 */
export function showSidebarView(
  viewId: string,
  json: any = allViews().find((v) => v.id === viewId)?.json
) {
  AppEnv.config.set(
    'core.messageListSidebar.panel',
    json?.sidebar?.mode === 'panel' ? `view:${viewId}` : 'contact'
  );
  // Asking for a View in the sidebar outranks having turned the sidebar off in Preferences.
  if (!WorkspaceStore.isThreadSidebarEnabled()) {
    AppEnv.config.set('core.workspace.showMessageListSidebar', true);
  }
  const sidebar = WorkspaceStore.Location.MessageListSidebar;
  if (WorkspaceStore.hiddenLocations().some((l: { id: string }) => l.id === sidebar.id)) {
    Actions.toggleWorkspaceLocationHidden(sidebar);
  }
  // A thread opened from a page View has the sidebar too; leaving for the mailbox would close it.
  if (WorkspaceStore.topSheet() !== WorkspaceStore.Sheet.Thread) FocusedPerspectiveStore.showMail();
}

/**
 * The authoring loop's host API: apply a revision and watch its diagnostics. A revision
 * replaces the View's code in place: mounted copies reload, and the host layout and sheet
 * stack stay put. Bringing the View on screen is the caller's decision.
 */
export const ViewAuthoring = {
  /** A screenshot of the View rendered from its mock-data.json (lib/mock/mock-render.tsx). */
  renderMockScreenshot,
  regenerateStarterPosters,

  /**
   * Writes the revision as the View; mounted copies reload from the registry change. Returns
   * the revision hash to match against diagnostics.
   */
  applyRevision(viewId: string, revision: ViewRevision) {
    const hash = writeView(viewId, revision);
    ViewDiagnostics.clear(viewId);
    return { revision: hash };
  },

  /**
   * Applies a revision and resolves once it renders cleanly, fails, or times out. A revision
   * that asks for access the user hasn't allowed waits for their answer first, and one that
   * declares `ai` waits for AI to be ready for it too; declining either fails the revision with
   * a record the agent sees.
   */
  async applyAndWait(viewId: string, revision: ViewRevision, { timeoutMs = 15000 } = {}) {
    const { revision: hash } = this.applyRevision(viewId, revision);
    const usesAI = declaredGrants(revision.manifest).permissions.includes('ai');
    const consent = await waitForConsent(viewId, CONSENT_TIMEOUT_MS);
    if (consent !== 'approved') {
      ViewDiagnostics.add({
        viewId,
        revision: hash,
        kind: 'consent',
        message: consentMessage(consent, usesAI),
      });
      return {
        revision: hash,
        status: consent === 'timeout' ? ('timeout' as const) : ('failed' as const),
        diagnostics: ViewDiagnostics.get(viewId, { revision: hash }),
      };
    }
    const outcome = await ViewDiagnostics.waitForOutcome(viewId, hash, timeoutMs);
    return { revision: hash, ...outcome };
  },

  reloadView(viewId: string) {
    return reloadMountedView(viewId);
  },

  captureViewPreview,

  getDiagnostics(viewId: string, opts?: { revision?: string }): Diagnostic[] {
    return ViewDiagnostics.get(viewId, opts);
  },

  /** Calls `callback` with each new record (for every View). Returns an unsubscribe. */
  onDiagnostic(callback: (d: Diagnostic) => void) {
    ViewDiagnostics.on('diagnostic', callback);
    return () => ViewDiagnostics.removeListener('diagnostic', callback);
  },

  listViews() {
    return allViews().map(({ id, name, placement, source, dir }) => ({
      id,
      name,
      placement,
      source,
      dir,
    }));
  },
};
