import fs from 'fs';
import path from 'path';
import { ComponentRegistry } from 'mailspring-exports';
import { onViewsChanged } from '../lib/main';
import { installDir } from '../lib/view-registry';

describe('the default sidebar panel', function () {
  const written: string[] = [];

  const add = (id: string, manifest: any) => {
    const dir = path.join(installDir(), id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ name: id, ...manifest }));
    written.push(dir);
    onViewsChanged({ viewIds: [], structural: true });
  };
  const panelView = { placement: 'thread-sidebar', sidebar: { mode: 'panel' } };

  const removeAll = () => {
    written.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
    onViewsChanged({ viewIds: [], structural: true });
  };

  beforeEach(function () {
    spyOn(ComponentRegistry, 'register');
    spyOn(ComponentRegistry, 'unregister');
    spyOn(AppEnv.config, 'set');
  });

  afterEach(removeAll);

  it('becomes the first panel View added, and stays when another is added', function () {
    add('spec-crm', panelView);
    expect(AppEnv.config.set).toHaveBeenCalledWith(
      'core.messageListSidebar.panel',
      'view:spec-crm'
    );
    add('spec-another', panelView);
    expect((AppEnv.config.set as any).callCount).toBe(1);
  });

  it('is unchanged by page Views and sidebar cards', function () {
    add('spec-page', { placement: 'page' });
    add('spec-card', { placement: 'thread-sidebar' });
    expect(AppEnv.config.set).not.toHaveBeenCalled();
  });

  it('becomes a View that turns into a panel when it is built', function () {
    add('spec-crm', { placement: 'page' });
    add('spec-crm', panelView);
    expect(AppEnv.config.set).toHaveBeenCalledWith(
      'core.messageListSidebar.panel',
      'view:spec-crm'
    );
  });
});
