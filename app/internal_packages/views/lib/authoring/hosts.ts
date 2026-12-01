import { EventEmitter } from 'events';

/** Something displaying a View that can reload it in place. Implemented by ViewHost. */
export interface ReloadableHost {
  viewId: string;
  reloadView(): void;
  /** The View's own pixels (no host chrome), or null when its page isn't showing. */
  capturePage(): Promise<Electron.NativeImage | null>;
  /** Width of the View's page in CSS px, or 0 when it isn't showing. */
  viewportWidth(): number;
}

const hosts = new Set<ReloadableHost>();

export function registerHost(host: ReloadableHost) {
  hosts.add(host);
  return () => hosts.delete(host);
}

export function hostsFor(viewId: string) {
  return [...hosts].filter((h) => h.viewId === viewId);
}

/** Reloads every mounted copy of the View. Returns how many were reloaded. */
export function reloadMountedView(viewId: string) {
  const matching = hostsFor(viewId);
  matching.forEach((h) => h.reloadView());
  return matching.length;
}

/**
 * `changed` (viewId, showing): a host started or stopped covering its View with a card the user
 * must answer (consent, or turning AI on). The authoring panel collapses out of its way.
 */
export const HostCardEvents = new EventEmitter();
HostCardEvents.setMaxListeners(100);

const viewsWithCards = new Set<string>();

export function setHostCard(viewId: string, showing: boolean) {
  if (showing === viewsWithCards.has(viewId)) return;
  if (showing) viewsWithCards.add(viewId);
  else viewsWithCards.delete(viewId);
  HostCardEvents.emit('changed', viewId, showing);
}

export function hostCardShowing(viewId: string) {
  return viewsWithCards.has(viewId);
}
