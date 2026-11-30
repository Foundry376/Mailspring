import { EventEmitter } from 'events';
import { AIStore, LocalModelStore } from 'mailspring-exports';
import type { AIReadiness } from 'mailspring-exports';
import {
  APPROVALS_CONFIG_KEY,
  approvedSubset,
  networkGrantsFromManifest,
} from '../../../src/browser/view-sandbox-policy';
import { ViewManifest, allViews } from './view-registry';
import { removeAllCredentials } from './credentials/store';

/**
 * Consent for what a View can do beyond reading mail summaries. The user approves a View's
 * permissions and network hosts once per View id, and the approval covers every revision of
 * it: a revision that asks for nothing new loads without asking again. A View whose manifest
 * declares anything outside its approval doesn't load; the host shows a consent card in its
 * place (view-host.tsx). The bridge (bridge/grant.ts) and the main process (view-sessions.ts)
 * only honor approved entries, so a revision written while the View is on screen can't use a
 * grant before the user sees it.
 *
 * Approvals only grow when the user allows more, and shrink when the View is reverted, so
 * Allow on a revision never outlives the revision.
 */

export type ViewPermission =
  | 'mail.bodies'
  | 'mail.modify'
  | 'calendar.read'
  | 'calendar.write'
  /** ai.extract, ai.summarize and ai.generate. A View that declares it never runs without AI. */
  | 'ai';

export const CONSENTED_PERMISSIONS: ViewPermission[] = [
  'mail.bodies',
  'mail.modify',
  'calendar.read',
  'calendar.write',
  'ai',
];

/**
 * The approval record behind a permission. Allowing `ai` with AI on this computer doesn't
 * cover sending mail to OpenRouter, so that's approved separately as `ai.remote`, and
 * switching backends asks again. `ai.remote` also covers local AI, which shares less.
 */
function approvalNames(permission: string): string[] {
  if (permission !== 'ai') return [permission];
  return AIStore.willRunRemotely() ? ['ai.remote'] : ['ai', 'ai.remote'];
}

function approvedIn(record: ViewGrants | undefined, permission: string) {
  const approved = (record && record.permissions) || [];
  return approvalNames(permission).some((name) => (approved as string[]).includes(name));
}

export interface ViewGrants {
  permissions: ViewPermission[];
  network: string[];
}

export const ConsentEvents = new EventEmitter();
ConsentEvents.setMaxListeners(100);

function approvals(): { [viewId: string]: ViewGrants } {
  return AppEnv.config.get(APPROVALS_CONFIG_KEY) || {};
}

function saveApproval(viewId: string, grants: ViewGrants | null) {
  const next = { ...approvals() };
  if (grants) next[viewId] = grants;
  else delete next[viewId];
  AppEnv.config.set(APPROVALS_CONFIG_KEY, next);
  ConsentEvents.emit('changed', viewId);
}

/** The permissions and hosts a manifest asks for that need the user's approval. */
export function declaredGrants(json: any): ViewGrants {
  const declared = json && Array.isArray(json.permissions) ? json.permissions : [];
  return {
    permissions: CONSENTED_PERMISSIONS.filter((p) => declared.includes(p)),
    network: networkGrantsFromManifest(json),
  };
}

export function approvedPermissions(viewId: string, declared: string[]) {
  return declared.filter((p) => approvedIn(approvals()[viewId], p));
}

export function hasApproval(viewId: string) {
  return Object.prototype.hasOwnProperty.call(approvals(), viewId);
}

/** What `view` declares that the user hasn't approved, or null if it may load. */
export function unapprovedGrants(view: ViewManifest): ViewGrants | null {
  const declared = declaredGrants(view.json);
  const all = approvals();
  const approved = {
    permissions: declared.permissions.filter((p) => approvedIn(all[view.id], p)),
    network: approvedSubset(declared.network, all, view.id, 'network'),
  };
  const missing: ViewGrants = {
    permissions: declared.permissions.filter((p) => !approved.permissions.includes(p)),
    network: declared.network.filter((h) => !approved.network.includes(h)),
  };
  return missing.permissions.length || missing.network.length ? missing : null;
}

/** Approves everything the View's current manifest declares, on top of earlier approvals. */
export function approveView(viewId: string) {
  const view = allViews().find((v) => v.id === viewId);
  if (!view) return;
  const declared = declaredGrants(view.json);
  const previous = approvals()[viewId] || { permissions: [], network: [] };
  const union = (a: string[], b: string[]) => [...new Set([...(a || []), ...b])];
  const names = declared.permissions.map((p) => approvalNames(p)[0]);
  saveApproval(viewId, {
    permissions: union(previous.permissions, names) as ViewPermission[],
    network: union(previous.network, declared.network),
  });
}

export type AIBlock = Exclude<AIReadiness, 'ready'>;

/**
 * Why a View that declares `ai`, and is allowed to use it, can't run yet (AIStore.readiness),
 * or null when it can run or doesn't use AI. The host shows a card until this clears, so the
 * View starts with AI ready.
 */
export function aiBlockFor(view: ViewManifest): AIBlock | null {
  if (!declaredGrants(view.json).permissions.includes('ai')) return null;
  const readiness = AIStore.readiness();
  return readiness === 'ready' ? null : readiness;
}

/** `what` the user declined: the access on the consent card, or turning AI on. */
export function declineView(viewId: string, what: 'access' | 'ai') {
  ConsentEvents.emit('declined', viewId, what);
}

/**
 * Called after a View is reverted: the approval shrinks to what the restored copy declares, so
 * a wider grant the user allowed for the replaced code doesn't carry over to a later revision.
 * With no View left, the approval and any stored credentials are forgotten.
 */
export function narrowApprovalToCurrent(viewId: string) {
  const view = allViews().find((v) => v.id === viewId);
  if (!view) {
    forgetView(viewId);
    return;
  }
  if (!hasApproval(viewId)) return;
  const declared = declaredGrants(view.json);
  const previous = approvals()[viewId];
  saveApproval(viewId, {
    permissions: (previous.permissions || []).filter((name: string) =>
      declared.permissions.some((p) => name === p || approvalNames(p).includes(name))
    ) as ViewPermission[],
    network: declared.network.filter((h) => (previous.network || []).includes(h)),
  });
}

/** Drops everything the user granted a View that no longer exists. */
export function forgetView(viewId: string) {
  if (hasApproval(viewId)) saveApproval(viewId, null);
  removeAllCredentials(viewId).catch((err) => console.warn(`Views: ${err.message}`));
}

/**
 * Resolves when the user allows or declines the View's pending grants and, for a View that
 * uses AI, once AI is ready for it; or after `timeoutMs`. Resolves `approved` at once if
 * nothing is pending.
 */
export type ConsentOutcome = 'approved' | 'declined' | 'ai-declined' | 'timeout';

export function waitForConsent(viewId: string, timeoutMs: number): Promise<ConsentOutcome> {
  const pending = () => {
    const view = allViews().find((v) => v.id === viewId);
    return !!view && (!!unapprovedGrants(view) || !!aiBlockFor(view));
  };
  if (!pending()) return Promise.resolve('approved');
  let stopListening = () => {};
  return new Promise((resolve) => {
    const finish = (result: ConsentOutcome) => {
      clearTimeout(timer);
      stopListening();
      ConsentEvents.removeListener('changed', onChanged);
      ConsentEvents.removeListener('declined', onDeclined);
      resolve(result);
    };
    const onChanged = (id: string) => {
      if (id === viewId && !pending()) finish('approved');
    };
    const onDeclined = (id: string, what: 'access' | 'ai') => {
      if (id === viewId) finish(what === 'ai' ? 'ai-declined' : 'declined');
    };
    const onAIChanged = () => onChanged(viewId);
    const unlisten = [AIStore.listen(onAIChanged), LocalModelStore.listen(onAIChanged)];
    const timer = setTimeout(() => finish('timeout'), timeoutMs);
    ConsentEvents.on('changed', onChanged);
    ConsentEvents.on('declined', onDeclined);
    stopListening = () => unlisten.forEach((u) => u());
  });
}
