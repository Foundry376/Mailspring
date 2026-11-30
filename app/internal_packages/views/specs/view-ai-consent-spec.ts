import fs from 'fs';
import os from 'os';
import path from 'path';
import { LocalModelStore } from 'mailspring-exports';
import { writeView } from '../lib/authoring/revisions';
import {
  aiBlockFor,
  approveView,
  declineView,
  unapprovedGrants,
  waitForConsent,
} from '../lib/consent';
import { grantForView } from '../lib/bridge/grant';
import { allViews } from '../lib/view-registry';
import * as credentials from '../lib/credentials/store';

function revision(permissions: string[]) {
  return {
    manifest: { name: 'Spec View', permissions },
    files: { 'View.jsx': 'export default () => null;\n' },
  };
}

const view = () => allViews().find((v) => v.id === 'spec-view');
const pendingPermissions = () => (unapprovedGrants(view()) || { permissions: [] }).permissions;

describe('Views that declare ai', function () {
  let configDir: string;
  let config: { [key: string]: any };
  let modelKind: string | null;

  beforeEach(function () {
    configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'views-ai-consent-'));
    config = {};
    modelKind = 'ready';
    spyOn(AppEnv, 'getConfigDirPath').andReturn(configDir);
    spyOn(AppEnv, 'inDevMode').andReturn(false);
    spyOn(AppEnv.config, 'get').andCallFake((key) => config[key]);
    spyOn(AppEnv.config, 'set').andCallFake((key, value) => (config[key] = value));
    spyOn(credentials, 'removeAllCredentials').andReturn(Promise.resolve());
    spyOn(LocalModelStore, 'status').andCallFake(() =>
      modelKind ? ({ state: { kind: modelKind, label: 'Model' } } as any) : null
    );
    writeView('spec-view', revision(['mail.bodies', 'ai']));
  });

  afterEach(function () {
    fs.rmSync(configDir, { recursive: true, force: true });
  });

  it('asks for ai like any other permission, and grants it once allowed', function () {
    expect(pendingPermissions()).toEqual(['mail.bodies', 'ai']);
    expect(grantForView('spec-view').permissions.has('ai')).toBe(false);
    approveView('spec-view');
    expect(unapprovedGrants(view())).toBe(null);
    expect(grantForView('spec-view').permissions.has('ai')).toBe(true);
  });

  it('holds the View back until AI is ready for it', function () {
    expect(aiBlockFor(view())).toBe('off');
    config['core.ai.enabled'] = true;
    modelKind = 'downloading';
    expect(aiBlockFor(view())).toBe('preparing');
    modelKind = 'system';
    expect(aiBlockFor(view())).toBe(null);
    modelKind = null;
    expect(aiBlockFor(view())).toBe('checking');
  });

  it('ignores AI readiness for a View that does not declare ai', function () {
    writeView('spec-view', revision(['mail.bodies']));
    expect(aiBlockFor(view())).toBe(null);
  });

  it('waits for AI as well as approval, and tells keeping AI off apart', async function () {
    approveView('spec-view');
    const declined = waitForConsent('spec-view', 1000);
    declineView('spec-view', 'ai');
    expect(await declined).toBe('ai-declined');

    config['core.ai.enabled'] = true;
    expect(await waitForConsent('spec-view', 1000)).toBe('approved');
  });
});
