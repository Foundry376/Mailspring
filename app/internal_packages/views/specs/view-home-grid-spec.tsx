import fs from 'fs';
import os from 'os';
import path from 'path';
import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';
import { ModalStore, WorkspaceStore } from 'mailspring-exports';
import { allViews, notifyViewsChanged, setExamplesEnabled } from '../lib/view-registry';
import { setPinned } from '../lib/nav/pins';
import { installStarter, listStarters } from '../lib/home/starters';
import { AgentActions, AgentSessionStore } from '../lib/agent/store';
import { ViewsHome } from '../lib/home/views-home';
import * as authoring from '../lib/authoring';

describe('Views home grid', function () {
  let configDir: string;
  let container: HTMLDivElement;
  let style: HTMLStyleElement;
  let topSheet: unknown;
  let ids: string[];

  const cardIds = () =>
    Array.from(
      container.querySelectorAll<HTMLElement>('[data-item-key]:not(.starter):not(.create)')
    ).map((el) => el.dataset.itemKey);
  const selectedId = () =>
    container.querySelector<HTMLElement>('.views-home-card.selected')?.dataset.itemKey || null;
  const card = (key: string) => container.querySelector<HTMLElement>(`[data-item-key="${key}"]`);
  const command = (name: string) => AppEnv.commands.dispatch(name);

  beforeEach(function () {
    configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'views-home-grid-'));
    spyOn(AppEnv, 'getConfigDirPath').andReturn(configDir);
    spyOn(AppEnv, 'inDevMode').andReturn(false);
    const config = {};
    spyOn(AppEnv.config, 'get').andCallFake((key) => config[key]);
    spyOn(AppEnv.config, 'set').andCallFake((key, value) => (config[key] = value));
    AgentSessionStore.configure({});
    spyOn(AgentActions, 'refreshUsage');
    topSheet = WorkspaceStore.Sheet.Views;
    spyOn(WorkspaceStore, 'topSheet').andCallFake(() => topSheet);

    const pages = listStarters().filter((s) => s.placement === 'page');
    ids = pages.slice(0, 5).map((s) => installStarter(s));

    // Package stylesheets aren't loaded in specs; this is the grid's shape at one width.
    style = document.createElement('style');
    style.textContent =
      '.views-home-grid { display: grid; grid-template-columns: repeat(3, 200px); }';
    document.head.appendChild(style);
    container = document.createElement('div');
    document.body.appendChild(container);
    ReactDOM.render(<ViewsHome />, container);
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    style.remove();
    fs.rmSync(configDir, { recursive: true, force: true });
  });

  it('lists pinned Views first, in the nav rail order', function () {
    ReactDOM.unmountComponentAtNode(container);
    setPinned(ids[3], true);
    setPinned(ids[1], true);
    ReactDOM.render(<ViewsHome />, container);
    expect(cardIds().slice(0, 2)).toEqual([ids[3], ids[1]]);
    expect(cardIds().length).toBe(ids.length);
  });

  describe('developer examples', function () {
    const toggle = () =>
      container.querySelector<HTMLElement>('.views-home-examples-header .slide-switch');
    const exampleIds = () =>
      allViews()
        .filter((v) => v.source === 'example')
        .map((v) => v.id);

    it('load only while switched on, in dev mode', function () {
      expect(toggle()).toBe(null);

      (AppEnv.inDevMode as any).andReturn(true);
      notifyViewsChanged([], true);
      expect(toggle().getAttribute('aria-checked')).toBe('false');
      expect(exampleIds()).toEqual([]);

      Simulate.click(toggle());
      expect(toggle().getAttribute('aria-checked')).toBe('true');
      expect(exampleIds()).toContain('sidebar-hello');
      expect(card('sidebar-hello')).not.toBe(null);

      Simulate.click(toggle());
      expect(exampleIds()).toEqual([]);
      expect(card('sidebar-hello')).toBe(null);
    });

    it('stay off outside dev mode, whatever the setting', function () {
      setExamplesEnabled(true);
      expect(exampleIds()).toEqual([]);
      expect(toggle()).toBe(null);
    });
  });

  it("doesn't let a card or its image be dragged", function () {
    const starterImage = card(`starter:${listStarters()[0].id}`).querySelector('img');
    [card(cardIds()[0]), starterImage].forEach((el) => {
      const event = new Event('dragstart', { bubbles: true, cancelable: true });
      el.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    });
  });

  it('selects a card on click and opens it on double-click, but not from its buttons', function () {
    const openView = spyOn(authoring, 'openView');
    const order = cardIds();
    Simulate.mouseDown(card(order[1]));
    expect(selectedId()).toBe(order[1]);

    Simulate.doubleClick(card(order[1]).querySelector('.views-home-icon-btn'));
    expect(openView).not.toHaveBeenCalled();
    Simulate.doubleClick(card(order[1]).querySelector('.views-home-card-body'));
    expect(openView).toHaveBeenCalledWith(order[1]);
  });

  it('moves through the grid with the arrow commands', function () {
    const order = cardIds();
    const grid = container.querySelector('.views-home-grid');
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    expect(columns).toBeGreaterThan(1);
    expect(columns).toBeLessThan(order.length - 1);

    (grid as HTMLElement).focus();
    command('core:next-item');
    expect(selectedId()).toBe(order[0]);
    command('core:move-right');
    expect(selectedId()).toBe(order[1]);
    command('core:next-item');
    expect(selectedId()).toBe(order[1 + columns]);
    command('core:move-left');
    expect(selectedId()).toBe(order[columns]);
    command('core:previous-item');
    expect(selectedId()).toBe(order[0]);
    command('core:previous-item');
    expect(selectedId()).toBe(order[0]);
    command('core:pop-sheet');
    expect(selectedId()).toBe(null);
  });

  it('moves from the last row of Installed into the starters and back', function () {
    const order = cardIds();
    Simulate.mouseDown(card(order[3]));
    command('core:next-item');
    expect(selectedId()).toBe(`starter:${listStarters()[0].id}`);
    command('core:previous-item');
    expect(selectedId()).toBe(order[3]);
  });

  it('lists the starter dashboards, then the sidebars', function () {
    const shown = Array.from(container.querySelectorAll<HTMLElement>('.starter')).map(
      (el) => el.dataset.itemKey
    );
    const keys = (placement: string) =>
      listStarters()
        .filter((s) => s.placement === placement)
        .map((s) => `starter:${s.id}`);
    expect(shown).toEqual([...keys('page'), ...keys('thread-sidebar')]);
  });

  it('fades the edges of a starter row that has more cards past them', function () {
    style.textContent +=
      '.views-home-scroller { width: 500px; overflow-x: auto; }' +
      '.views-home-scroller .views-home-grid { grid-template-columns: none; width: max-content;' +
      ' grid-auto-flow: column; grid-auto-columns: 200px; }';
    const scroller = container.querySelector<HTMLElement>('.views-home-scroller');
    const state = () => [
      scroller.classList.contains('more-before'),
      scroller.classList.contains('more-after'),
    ];
    Simulate.scroll(scroller);
    expect(state()).toEqual([false, true]);
    scroller.scrollLeft = 100;
    Simulate.scroll(scroller);
    expect(state()).toEqual([true, true]);
    scroller.scrollLeft = scroller.scrollWidth;
    Simulate.scroll(scroller);
    expect(state()).toEqual([true, false]);
  });

  describe('adding a starter that already has a copy', function () {
    const addWithEnter = (answer: string) => {
      spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake((options) =>
        options.buttons.indexOf(answer)
      );
      const starter = listStarters().find((s) => s.placement === 'page');
      Simulate.mouseDown(card(`starter:${starter.id}`));
      command('core:focus-item');
      return allViews().filter((v) => v.json.starter?.id === starter.id);
    };

    it('adds a numbered copy with Enter once you confirm', function () {
      const openView = spyOn(authoring, 'openView');
      const copies = addWithEnter('Add Another Copy');
      expect(copies.length).toBe(2);
      const added = copies.find((v) => !ids.includes(v.id));
      expect(added.name).toBe(`${copies.find((v) => ids.includes(v.id)).name} 2`);
      expect(openView).toHaveBeenCalledWith(added.id);
    });

    it('adds nothing if you cancel', function () {
      const openView = spyOn(authoring, 'openView');
      expect(addWithEnter('Cancel').length).toBe(1);
      expect(openView).not.toHaveBeenCalled();
    });
  });

  it('ends Installed with a card that opens the new-View form on one click or Enter', function () {
    const openNew = spyOn(AgentActions, 'openNew').andReturn(Promise.resolve());
    const order = cardIds();
    expect(card(order[order.length - 1]).nextElementSibling).toBe(card('create'));

    Simulate.click(card('create'));
    expect(openNew.callCount).toBe(1);

    Simulate.mouseDown(card(order[order.length - 1]));
    command('core:move-right');
    expect(selectedId()).toBe('create');
    command('core:focus-item');
    expect(openNew.callCount).toBe(2);
    command('core:delete-item');
    expect(cardIds()).toEqual(order);
  });

  it('shows the create card when there are no Views', function () {
    ReactDOM.unmountComponentAtNode(container);
    fs.rmSync(path.join(configDir, 'views'), { recursive: true, force: true });
    ReactDOM.render(<ViewsHome />, container);
    expect(cardIds()).toEqual([]);
    expect(card('create')).not.toBe(null);
    expect(container.querySelector('h2').textContent).toBe('Installed (0)');
  });

  it('opens the selected View with Enter', function () {
    const openView = spyOn(authoring, 'openView');
    const order = cardIds();
    Simulate.mouseDown(card(order[2]));
    command('core:focus-item');
    expect(openView).toHaveBeenCalledWith(order[2]);
  });

  describe('removing', function () {
    let dialog;

    beforeEach(function () {
      const remote = require('@electron/remote');
      dialog = remote.dialog;
      spyOn(remote.session, 'fromPartition').andReturn({
        clearStorageData: () => Promise.resolve(),
        clearCache: () => Promise.resolve(),
      });
      spyOn(dialog, 'showMessageBoxSync').andReturn(0);
    });

    it('asks before removing the selected View, then selects the next one', function () {
      const order = cardIds();
      Simulate.mouseDown(card(order[1]));
      command('core:delete-item');
      expect(dialog.showMessageBoxSync).toHaveBeenCalled();
      expect(allViews().find((v) => v.id === order[1])).toBeUndefined();
      expect(selectedId()).toBe(order[2]);
    });

    it('selects the next card after the Remove button too', function () {
      const order = cardIds();
      const remove = card(order[1]).querySelector<HTMLElement>('[aria-label="Remove"]');
      Simulate.mouseDown(remove);
      Simulate.click(remove);
      expect(allViews().find((v) => v.id === order[1])).toBeUndefined();
      expect(selectedId()).toBe(order[2]);
    });
  });

  it('drops the selection when the selected View is removed elsewhere', function () {
    const order = cardIds();
    Simulate.mouseDown(card(order[1]));
    fs.rmSync(path.join(configDir, 'views', order[1]), { recursive: true, force: true });
    notifyViewsChanged([order[1]], true);
    expect(cardIds()).not.toContain(order[1]);
    expect(selectedId()).toBe(null);
  });

  it('ignores the keys until a card or grid has focus', function () {
    const openView = spyOn(authoring, 'openView');
    (document.activeElement as HTMLElement)?.blur();
    command('core:next-item');
    command('core:focus-item');
    expect(selectedId()).toBe(null);
    expect(openView).not.toHaveBeenCalled();
  });

  it('ignores the keys while a modal is open over it, and takes them back after', function () {
    const openView = spyOn(authoring, 'openView');
    const order = cardIds();
    Simulate.mouseDown(card(order[0]));
    ModalStore.openModal({ component: <button>Done</button>, width: 200, height: 100 });
    expect(container.contains(document.activeElement)).toBe(false);
    command('core:move-right');
    command('core:focus-item');
    expect(selectedId()).toBe(order[0]);
    expect(openView).not.toHaveBeenCalled();

    ModalStore.closeModal();
    command('core:move-right');
    expect(selectedId()).toBe(order[1]);
  });

  it('ignores the keys while a View is open over the home', function () {
    const openView = spyOn(authoring, 'openView');
    Simulate.mouseDown(card(cardIds()[0]));
    topSheet = { id: 'ViewPage' };
    command('core:move-right');
    command('core:focus-item');
    expect(selectedId()).toBe(cardIds()[0]);
    expect(openView).not.toHaveBeenCalled();
  });
});
