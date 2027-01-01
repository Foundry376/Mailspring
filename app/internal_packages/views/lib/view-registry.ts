import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import { EXAMPLES_CONFIG_KEY } from '../../../src/browser/view-sandbox-policy';
import { apiVersionOf } from './api-version';

export type ViewSource = 'user' | 'example';

export interface ViewManifest {
  id: string;
  name: string;
  placement: 'page' | 'thread-sidebar';
  permissions: string[];
  /** The View API the View was written against (lib/api-version.ts). */
  apiVersion: string;
  dir: string;
  source: ViewSource;
  /** False until the View has a View.jsx: the agent is still building it. */
  built: boolean;
  /** The raw manifest.json, for placement-specific options (e.g. `sidebar`). */
  json: any;
}

// Must match VIEW_ID_REGEXP in app/src/browser/view-sandbox-policy.ts, which is what actually
// decides whether a View's partition gets a session.
export const VIEW_ID_REGEXP = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function installDir() {
  return path.join(AppEnv.getConfigDirPath(), 'views');
}

export function examplesDir() {
  return path.join(__dirname, '..', 'examples');
}

export function examplesEnabled(): boolean {
  return AppEnv.inDevMode() && !!AppEnv.config.get(EXAMPLES_CONFIG_KEY);
}

/** Loads or unloads the dev examples. Takes effect at once, sidebar Views included. */
export function setExamplesEnabled(enabled: boolean) {
  AppEnv.config.set(EXAMPLES_CONFIG_KEY, enabled);
  notifyViewsChanged([], true);
}

/**
 * Bundle roots in precedence order; the first root containing a View wins. The main process
 * resolves bundles in the same order (viewPaths in app/src/browser/view-sessions.ts).
 */
export function viewBundleRoots(): { root: string; source: ViewSource }[] {
  const roots: { root: string; source: ViewSource }[] = [{ root: installDir(), source: 'user' }];
  if (examplesEnabled()) {
    roots.push({ root: examplesDir(), source: 'example' });
  }
  return roots;
}

export function readManifest(dir: string, id: string, source: ViewSource): ViewManifest {
  const json = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  return {
    id,
    dir,
    source,
    json,
    built: fs.existsSync(path.join(dir, 'View.jsx')),
    name: json.name || id,
    placement: json.placement === 'thread-sidebar' ? 'thread-sidebar' : 'page',
    permissions: Array.isArray(json.permissions) ? json.permissions : [],
    apiVersion: apiVersionOf(json),
  };
}

/** Every View, keyed by directory name; the user's own shadow dev examples with the same id. */
export function allViews(): ViewManifest[] {
  const views = new Map<string, ViewManifest>();
  for (const { root, source } of viewBundleRoots()) {
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(root);
    } catch {
      continue;
    }
    for (const id of entries.sort()) {
      if (!VIEW_ID_REGEXP.test(id) || views.has(id)) continue;
      const dir = path.join(root, id);
      try {
        views.set(id, readManifest(dir, id, source));
      } catch (err) {
        console.warn(`Views: skipping ${dir}: ${err.message}`);
      }
    }
  }
  return [...views.values()];
}

/** `name`, or `name 2`, `name 3`… when a View already has it, so copies can be told apart. */
export function uniqueViewName(name: string) {
  const taken = new Set(allViews().map((v) => v.name.trim().toLowerCase()));
  let candidate = name;
  for (let n = 2; taken.has(candidate.trim().toLowerCase()); n++) candidate = `${name} ${n}`;
  return candidate;
}

/** The manifest under uniqueViewName(), with its sidebar title numbered to match. */
export function withUniqueName(manifest: { [key: string]: any }) {
  const name = uniqueViewName(manifest.name);
  if (name === manifest.name) return manifest;
  const suffix = name.slice(manifest.name.length);
  const sidebar = manifest.sidebar;
  const title = sidebar && typeof sidebar.title === 'string' ? sidebar.title.trim() : '';
  return {
    ...manifest,
    name,
    ...(title ? { sidebar: { ...sidebar, title: `${title}${suffix}` } } : {}),
  };
}

/**
 * Emits `changed` with the ids of Views whose bundles changed on disk, and whether the change
 * may affect the set of Views or their manifests (`structural`). The package reloads the
 * affected Views and, for structural changes, re-registers sidebar entries.
 */
export const ViewRegistryEvents = new EventEmitter();
ViewRegistryEvents.setMaxListeners(50);

export interface ViewsChange {
  viewIds: string[];
  structural: boolean;
}

export function notifyViewsChanged(viewIds: string[], structural = false) {
  ViewRegistryEvents.emit('changed', { viewIds, structural } as ViewsChange);
}
